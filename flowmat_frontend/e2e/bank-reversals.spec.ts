import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Money that came and went back in one file (ADR-100), with made-up rows: not recorded unless the person says it did not go
// back, and for a line recorded earlier the screen says what to cancel.
for (const side of [
  { name: 'deposit', path: 'receivables', api: '/api/customer-payments/bank-import', region: 'Bank deposits',
    input: 'Bank statement file', csv: 'date,amount,출금액,depositor\n2041-09-01,5000,,Mill\n2041-09-02,,5000,Mill\n2041-09-01,900,,Mill\n' },
  { name: 'withdrawal', path: 'payables', api: '/api/supplier-payments/bank-import', region: 'Bank withdrawals',
    input: 'Bank statement file for payments', csv: 'date,출금액,입금액,받는분\n2041-09-01,5000,,Mill\n2041-09-02,,5000,Mill\n2041-09-01,900,,Mill\n' },
]) {
  test(`a ${side.name} that went back is not recorded unless said`, async ({ page }) => {
    type Sent = { dryRun: boolean; rows: { amount: string; partnerId: string | null; skip?: boolean }[] }
    const sent: Sent[] = []
    let earlier = false
    const row = (n: number, amount: number) => ({ row: n, receivedOn: '2041-09-01', paidOn: '2041-09-01', amount,
      depositor: 'Mill', payee: 'Mill', status: earlier && n === 1 ? 'already' : 'match', partnerId: 'mill', partnerName: 'Mill',
      candidates: [], paymentNumber: earlier && n === 1 ? 'PAY-0009' : null, message: null, needsConfirmation: false,
      duplicateOf: null })
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const request = route.request()
      const { pathname } = new URL(request.url())
      if (await answerAuth(route, pathname)) return
      if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
      if (pathname === '/api/partners') {
        return ok(route, [{ partnerId: 'mill', partnerName: 'Mill', projectId: 'prj-back', customer: true, supplier: true,
          active: true, version: 0 }])
      }
      if (pathname === side.api) {
        const body = request.postDataJSON() as Sent
        sent.push(body)
        return ok(route, { dryRun: body.dryRun, matched: 2, recorded: 1, already: 0, unmatched: 0, errors: 0,
          rows: [row(1, 5000), row(2, 900)] })
      }
      return ok(route, [])
    })
    await mockedLogin(page)
    await page.goto(`/projects/prj-back/billing/${side.path}`)
    const panel = page.getByRole('region', { name: side.region })
    const file = { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(side.csv) }
    await panel.getByLabel(side.input).setInputFiles(file)
    await expect(panel).toContainText('This file shows it going back on 2041-09-02, so it is not ticked to record.')
    await panel.getByRole('button', { name: side.name === 'deposit' ? 'Record 1 deposits' : 'Record 1 payments' }).click()
    await expect.poll(() => sent.length).toBe(2)
    expect(sent[1].rows.map((one) => (side.name === 'deposit' ? Boolean(one.skip) : one.partnerId === null)))
      .toEqual([true, false])

    // The person says it did not go back.
    await panel.getByLabel(side.input).setInputFiles(file)
    if (side.name === 'deposit') await panel.getByLabel('Record deposit 1 although it went back').check()
    else await panel.getByLabel('Record withdrawal 1').check()
    await panel.getByRole('button', { name: side.name === 'deposit' ? 'Record 2 deposits' : 'Record 2 payments' }).click()
    await expect.poll(() => sent.length).toBe(4)
    expect(sent[3].rows.map((one) => [Boolean(one.skip), one.partnerId])).toEqual([[false, 'mill'], [false, 'mill']])

    // Recorded from an earlier file: what there is to do is said, nothing is cancelled for them.
    earlier = true
    await panel.getByLabel(side.input).setInputFiles(file)
    await expect(panel).toContainText('This file shows it going back on 2041-09-02. Cancel PAY-0009 if it did.')
  })
}

// The line that is itself the money coming back is not a new payment either: here a customer who is also a supplier.
test('the line that came back is not recorded as a new deposit, and its note sits under the status', async ({ page }) => {
  type Sent = { dryRun: boolean; rows: { skip?: boolean }[] }
  const sent: Sent[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/customer-payments/bank-import') {
      const body = request.postDataJSON() as Sent
      sent.push(body)
      return ok(route, { dryRun: body.dryRun, matched: 1, recorded: 0, already: 0, unmatched: 0, errors: 0,
        rows: [{ row: 1, receivedOn: '2041-09-06', amount: 8000, depositor: 'Mill', status: 'match', partnerId: 'mill',
          partnerName: 'Mill', candidates: [], paymentNumber: null, message: null, needsConfirmation: false, duplicateOf: null }] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/projects/prj-back/billing/receivables')
  const panel = page.getByRole('region', { name: 'Bank deposits' })
  await panel.getByLabel('Bank statement file').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv',
    buffer: Buffer.from('date,amount,출금액,depositor\n2041-09-05,,8000,Mill\n2041-09-06,8000,,Mill\n') })
  const note = panel.getByText('This looks like money that went out on 2041-09-05 coming back, so it is not ticked to record.')
  await expect(note).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Record 0 deposits' })).toBeDisabled()
  // On a phone the note has the width of the line, not of one narrow column.
  expect((await note.boundingBox())!.width).toBeGreaterThan(200)
  await panel.getByLabel('Record deposit 1 although it went back').check()
  await panel.getByRole('button', { name: 'Record 1 deposits' }).click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1].rows.map((one) => Boolean(one.skip))).toEqual([false])
})
