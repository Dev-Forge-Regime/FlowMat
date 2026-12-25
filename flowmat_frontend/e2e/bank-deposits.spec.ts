import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Bank deposits (ADR-073): a statement saved as CSV is checked first, each deposit matched to a customer by its depositor or
// chosen here, and only then recorded; what the server matched and what was chosen go back with the rows.
test('bank deposits: check a statement, choose a customer, record', async ({ page }) => {
  const projectId = 'prj-bank'
  const sent: { dryRun: unknown; rows: unknown }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const partner = (partnerId: string, partnerName: string) => ({ partnerId, projectId, partnerCode: null, partnerName, customer: true,
    supplier: false, businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null,
    paymentTermsDays: null, creditLimit: null, note: null, active: true, version: 0, createdBy: 'demo-owner',
    createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null })
  const customers = [partner('bakery', 'Bakery Co'), partner('cafe-1', 'Cafe One'), partner('cafe-2', 'Cafe Two')]
  const result = (row: number, receivedOn: string, amount: number, depositor: string, status: string, partnerId: string | null,
    partnerName: string | null, extra: Record<string, unknown> = {}) => ({ row, receivedOn, amount, depositor, status, partnerId,
    partnerName, candidates: [], paymentNumber: null, message: null, ...extra })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/period-closes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, customers)
    if (method === 'GET' && ['/api/sales-invoices', '/api/receivables', '/api/customer-payments', '/api/customer-refunds'].includes(pathname)) return ok(route, [])
    if (method === 'POST' && pathname === '/api/customer-payments/bank-import') {
      const body = request.postDataJSON() as { dryRun: boolean; rows: unknown }
      sent.push({ dryRun: body.dryRun, rows: body.rows })
      if (body.dryRun) {
        return ok(route, { dryRun: true, matched: 1, recorded: 0, already: 0, unmatched: 1, errors: 0, rows: [
          result(1, '2041-09-01', 5000, 'BAKERY CO', 'match', 'bakery', 'Bakery Co'),
          result(2, '2041-09-02', 3000, 'CAFE', 'ambiguous', null, null, { candidates: [
            { partnerId: 'cafe-1', partnerName: 'Cafe One' }, { partnerId: 'cafe-2', partnerName: 'Cafe Two' }] }),
        ] })
      }
      return ok(route, { dryRun: false, matched: 0, recorded: 2, already: 0, unmatched: 0, errors: 0, rows: [
        result(1, '2041-09-01', 5000, 'BAKERY CO', 'recorded', 'bakery', 'Bakery Co', { paymentNumber: 'RCV-0001' }),
        result(2, '2041-09-02', 3000, 'CAFE', 'recorded', 'cafe-2', 'Cafe Two', { paymentNumber: 'RCV-0002' }),
      ] })
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/receivables`)
  const panel = page.getByRole('region', { name: 'Bank deposits' })
  await expect(panel).toBeVisible({ timeout: 15_000 })

  // A file without the columns is stopped here.
  await panel.getByLabel('Bank statement file').setInputFiles({ name: 'wrong.csv', mimeType: 'text/csv',
    buffer: Buffer.from('date,amount\n2041-09-01,100\n') })
  await expect(panel.getByRole('alert')).toHaveText('The file needs date, deposit amount and depositor columns.')
  expect(sent).toEqual([])

  // Checked first: one matched, one to choose; a withdrawal line is left out.
  await panel.getByLabel('Bank statement file').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv',
    buffer: Buffer.from('거래일시,출금액,입금액,입금자명,적요\n2041.09.01 10:22,,"5,000",BAKERY CO,\n2041.09.01,700,,,\n2041.09.02,,3000,CAFE,Sept\n') })
  await expect(panel.getByRole('status')).toHaveText('1 matched, 1 need a customer, 0 with problems.')
  await expect(panel.getByLabel('Customer of deposit 1')).toHaveValue('bakery')
  await expect(panel.getByRole('button', { name: 'Record 1 deposits' })).toBeEnabled()
  await panel.getByLabel('Customer of deposit 2').selectOption('cafe-2')
  await panel.getByRole('button', { name: 'Record 2 deposits' }).click()
  await expect(panel.getByRole('status')).toHaveText('Recorded 2; 0 were recorded before; 0 left without a customer.')
  await expect(panel.getByRole('table', { name: 'Deposits' }).getByRole('row', { name: /RCV-0002/ })).toContainText('Cafe Two')

  expect(sent).toEqual([
    { dryRun: true, rows: [
      { receivedOn: '2041.09.01 10:22', amount: '5,000', depositor: 'BAKERY CO', memo: '', partnerId: null },
      { receivedOn: '2041.09.02', amount: '3000', depositor: 'CAFE', memo: 'Sept', partnerId: null }] },
    { dryRun: false, rows: [
      { receivedOn: '2041.09.01 10:22', amount: '5,000', depositor: 'BAKERY CO', memo: '', partnerId: 'bakery' },
      { receivedOn: '2041.09.02', amount: '3000', depositor: 'CAFE', memo: 'Sept', partnerId: 'cafe-2' }] },
  ])
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})

// A name tied to a customer earlier (ADR-093) is suggested, recorded only once confirmed, and can be forgotten from the list.
test('bank deposits: a remembered depositor is marked and can be forgotten', async ({ page }) => {
  const projectId = 'prj-memory'
  let forgotten: string | null = null
  const recorded: { partnerId: string | null }[][] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    const { search } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') return ok(route, [{ partnerId: 'bakery', projectId, partnerName: 'Bakery Co', customer: true,
      supplier: false, active: true, version: 0 }])
    if (pathname === '/api/customer-payments/bank-import' && !(request.postDataJSON() as { dryRun: boolean }).dryRun) {
      recorded.push((request.postDataJSON() as { rows: { partnerId: string | null }[] }).rows)
      return ok(route, { dryRun: false, matched: 0, recorded: 1, already: 0, unmatched: 0, errors: 0, rows: [] })
    }
    if (pathname === '/api/customer-payments/bank-import') return ok(route, { dryRun: true, matched: 1, recorded: 0, already: 0,
      unmatched: 0, errors: 0, rows: [{ row: 1, receivedOn: '2041-09-01', amount: 5000, depositor: '홍길동', status: 'match',
        partnerId: 'bakery', partnerName: 'Bakery Co', candidates: [], paymentNumber: null,
        message: 'Remembered from an earlier choice.', remembered: true, needsConfirmation: true },
      { row: 2, receivedOn: '2041-09-02', amount: 3000, depositor: '대한', status: 'match', partnerId: 'bakery',
        partnerName: 'Bakery Co', candidates: [], paymentNumber: null, message: 'Matched by part of the name; check it.',
        remembered: false, needsConfirmation: true }] })
    if (pathname === '/api/customer-payments/bank-import/depositors') return ok(route, forgotten ? [] : [{ memoryId: 'mem-1',
      depositor: '홍길동', partnerId: 'bakery', partnerName: 'Bakery Co', active: true, updatedAt: '2041-08-01T00:00:00Z' }])
    if (pathname === '/api/customer-payments/bank-import/depositors/mem-1' && request.method() === 'DELETE') {
      forgotten = search
      return ok(route, null)
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/receivables`)
  const panel = page.getByRole('region', { name: 'Bank deposits' })
  await panel.getByLabel('Bank statement file').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv',
    buffer: Buffer.from('date,amount,depositor\n2041-09-01,5000,홍길동\n2041-09-02,3000,대한\n') })
  await expect(panel.getByRole('table', { name: 'Deposits' })).toContainText('remembered; confirm')
  // The suggestion alone records nothing.
  await expect(panel.getByRole('button', { name: 'Record 0 deposits' })).toBeDisabled()
  await expect(panel).toContainText('2 suggestions are not recorded until you confirm them.')
  await expect(panel.getByRole('table', { name: 'Deposits' })).toContainText('part of the name; confirm')
  await panel.getByLabel('Confirm the suggested customer of deposit 1').check()
  await panel.getByText('Remembered depositor names', { exact: true }).click()
  const names = panel.getByRole('table', { name: 'Remembered depositor names' })
  await names.getByRole('button', { name: 'Forget 홍길동 for Bakery Co' }).click()
  await expect(panel).toContainText('No name is remembered yet.')
  expect(forgotten).toBe(`?projectId=${projectId}`)
  await panel.getByRole('button', { name: 'Record 1 deposits' }).click()
  await expect.poll(() => recorded.length).toBe(1)
  expect(recorded[0][0].partnerId).toBe('bakery')
  // The partial match nobody confirmed is sent without a customer.
  expect(recorded[0][1].partnerId).toBeNull()
})

// A deposit like a payment already there (ADR-073 decision 6): not ticked, and recorded only when the person ticks it, also
// when the server says so only on recording.
test('bank deposits: the same payment already there waits for a tick', async ({ page }) => {
  const sent: { dryRun: boolean; rows: { partnerId: string | null; allowDuplicate?: boolean }[] }[] = []
  const row = (n: number, extra: Record<string, unknown>) => ({ row: n, receivedOn: '2041-09-01', amount: 5000,
    depositor: 'Bakery Co', status: 'match', partnerId: 'bakery', partnerName: 'Bakery Co', candidates: [], paymentNumber: null,
    message: null, duplicateOf: null, ...extra })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') return ok(route, [{ partnerId: 'bakery', projectId: 'prj-twice', partnerName: 'Bakery Co',
      customer: true, supplier: false, active: true, version: 0 }])
    if (pathname === '/api/customer-payments/bank-import') {
      const body = request.postDataJSON() as (typeof sent)[number]
      sent.push(body)
      const rows = body.dryRun ? [row(1, { duplicateOf: 'RCV-0001' }), row(2, {})]
        : sent.length === 2 ? [row(1, { status: 'duplicate', duplicateOf: 'RCV-0001' }),
          row(2, { status: 'duplicate', duplicateOf: 'RCV-0002' })]
          : [row(1, { status: 'recorded', paymentNumber: 'RCV-0003' }), row(2, { status: 'recorded', paymentNumber: 'RCV-0004' })]
      return ok(route, { dryRun: body.dryRun, matched: 2, recorded: 0, already: 0, unmatched: 0, errors: 0, rows })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-twice/billing/receivables')
  const panel = page.getByRole('region', { name: 'Bank deposits' })
  await panel.getByLabel('Bank statement file').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv',
    buffer: Buffer.from('date,amount,depositor\n2041-09-01,5000,Bakery Co\n2041-09-01,5000,Bakery Co\n') })
  await expect(panel.getByRole('button', { name: 'Record 1 deposits' })).toBeEnabled()
  await expect(panel.getByLabel('Record deposit 1 too')).not.toBeChecked()
  await panel.getByRole('button', { name: 'Record 1 deposits' }).click()
  const again = panel.getByRole('button', { name: 'Record the ticked ones too' })
  await expect(again).toBeDisabled()
  await panel.getByLabel('Record deposit 2 too').check()
  await again.click()
  await expect(panel.getByRole('table', { name: 'Deposits' })).toContainText('RCV-0004')
  expect(sent[1].rows.map((one) => one.allowDuplicate)).toEqual([undefined, undefined])
  expect(sent[2].rows.map((one) => one.allowDuplicate)).toEqual([undefined, true])
})

// "Record it too" is said about one customer and one sending: another choice, or taking the tick back after a failed sending,
// sends nothing that allows a second record.
test('bank deposits: a tick to record twice does not outlive what it was said about', async ({ page }) => {
  const sent: { dryRun: boolean; rows: { partnerId: string | null; allowDuplicate?: boolean }[] }[] = []
  let fail = true
  const partner = (partnerId: string, partnerName: string) => ({ partnerId, projectId: 'prj-tick', partnerName, customer: true,
    supplier: false, active: true, version: 0 })
  const row = (n: number) => ({ row: n, receivedOn: '2041-09-01', amount: 5000, depositor: 'Bakery Co', status: 'match',
    partnerId: 'bakery', partnerName: 'Bakery Co', candidates: [], paymentNumber: null, message: null, duplicateOf: 'RCV-0001' })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') return ok(route, [partner('bakery', 'Bakery Co'), partner('cafe', 'Cafe One')])
    if (pathname === '/api/customer-payments/bank-import') {
      const body = request.postDataJSON() as (typeof sent)[number]
      sent.push(body)
      if (!body.dryRun && fail) {
        fail = false
        return route.fulfill({ status: 500, contentType: 'application/json',
          body: JSON.stringify({ success: false, data: null, message: 'Lost on the way.' }) })
      }
      return ok(route, { dryRun: body.dryRun, matched: 2, recorded: 0, already: 0, unmatched: 0, errors: 0,
        rows: [row(1), row(2)] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-tick/billing/receivables')
  const panel = page.getByRole('region', { name: 'Bank deposits' })
  await panel.getByLabel('Bank statement file').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv',
    buffer: Buffer.from('date,amount,depositor\n2041-09-01,5000,Bakery Co\n2041-09-01,5000,Bakery Co\n') })
  await panel.getByLabel('Record deposit 1 too').check()
  await panel.getByLabel('Record deposit 2 too').check()
  // Row 1 goes to another customer.
  await panel.getByLabel('Customer of deposit 1').selectOption('cafe')
  await panel.getByRole('button', { name: 'Record 2 deposits' }).click()
  await expect(panel.getByRole('alert')).toContainText('Lost on the way.')
  expect(sent[1].rows.map((one) => [one.partnerId, one.allowDuplicate])).toEqual([['cafe', undefined], ['bakery', true]])
  // The tick of row 2 is taken back before trying again.
  await panel.getByLabel('Record deposit 2 too').uncheck()
  await panel.getByRole('button', { name: 'Record 1 deposits' }).click()
  await expect.poll(() => sent.length).toBe(3)
  expect(sent[2].rows.map((one) => one.allowDuplicate)).toEqual([undefined, undefined])
})
