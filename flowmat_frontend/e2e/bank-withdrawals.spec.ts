import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Bank withdrawals as supplier payments (ADR-095), with made-up rows: only the full-name match starts ticked; wages, a
// part-of-name match and a payment already there wait for a person; only ticked rows are sent with a supplier.
test('record the ticked withdrawals of a bank statement as supplier payments', async ({ page }) => {
  const projectId = 'prj-withdrawals'
  type Sent = { dryRun: boolean; rows: { payee: string; partnerId: string | null; allowDuplicate: boolean }[] }
  const sent: Sent[] = []
  const supplier = (partnerId: string, partnerName: string) =>
    ({ partnerId, partnerName, projectId, supplier: true, customer: false, active: true })
  const found = (row: number, amount: number, payee: string, extra: Record<string, unknown>) => ({ row, paidOn: '2041-09-01',
    amount, payee, status: 'unmatched', partnerId: null, partnerName: null, candidates: [], paymentNumber: null, message: null,
    needsConfirmation: false, duplicateOf: null, ...extra })
  const mill = { status: 'match', partnerId: 'mill', partnerName: 'Mill' }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') return ok(route, [supplier('mill', 'Mill'), supplier('dairy', 'Dairy Farm')])
    if (pathname === '/api/purchase-invoices') {
      return ok(route, [{ invoiceId: 'i1', invoiceNumber: 'PIN-0001', status: 'recorded', partnerId: 'mill', partnerName: 'Mill',
        issueDate: '2041-08-01', dueDate: '2041-08-31', totalAmount: 30000, paidAmount: 0, balance: 30000, lines: [] }])
    }
    if (pathname === '/api/supplier-payments/bank-import') {
      const body = request.postDataJSON() as Sent
      sent.push(body)
      const rows = [found(1, 33000, 'Mill', mill), found(2, 2000000, 'Wages', {}),
        found(3, 900, 'Dairy', { status: 'match', partnerId: 'dairy', partnerName: 'Dairy Farm', needsConfirmation: true }),
        found(4, 5000, 'Mill', { ...mill, duplicateOf: 'PAY-0001' })]
      if (body.dryRun) return ok(route, { dryRun: true, matched: 3, recorded: 0, already: 0, unmatched: 1, errors: 0, rows })
      return ok(route, { dryRun: false, matched: 0, recorded: 2, already: 0, unmatched: 2, errors: 0, rows: [
        { ...rows[0], status: 'recorded', paymentNumber: 'PAY-0002' }, { ...rows[1], status: 'skipped' },
        { ...rows[2], status: 'skipped' }, { ...rows[3], status: 'recorded', paymentNumber: 'PAY-0003' }] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/payables`)
  const panel = page.getByRole('region', { name: 'Bank withdrawals' })
  await panel.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(
    'date,출금액,입금액,받는분\n2041-09-01,"33,000",,Mill\n2041-09-01,2000000,,Wages\n2041-09-01,900,,Dairy\n2041-09-01,5000,,Mill\n2041-09-01,,777,Customer\n') })

  const table = panel.getByRole('table', { name: 'Withdrawals' })
  await expect(table.getByRole('row')).toHaveCount(5)
  const tick = (n: number) => table.getByLabel(`Record withdrawal ${n}`)
  await expect(tick(1)).toBeChecked()
  for (const n of [2, 3, 4]) await expect(tick(n)).not.toBeChecked()
  await expect(tick(2)).toBeDisabled()
  // 30,000 goes on the open invoice; the rest is paid ahead.
  await expect(table.getByRole('row').nth(1)).toContainText('PIN-0001 30,000 · On no invoice: 3,000')
  await expect(table.getByRole('row').nth(4)).toContainText('PAY-0001 already paid this')
  await tick(4).check()
  await panel.getByRole('button', { name: 'Record 2 payments' }).click()

  await expect(table.getByRole('row').nth(1)).toContainText('recorded · PAY-0002')
  await expect(table.getByRole('row').nth(2)).toContainText('not picked')
  await expect(panel).toContainText('Recorded 2; 0 were recorded before; 2 not recorded.')
  expect(sent.map((one) => one.dryRun)).toEqual([true, false])
  // The deposit is not among the rows.
  expect(sent[1].rows.map((one) => [one.payee, one.partnerId, one.allowDuplicate])).toEqual([
    ['Mill', 'mill', false], ['Wages', null, false], ['Dairy', null, false], ['Mill', 'mill', true]])
})
