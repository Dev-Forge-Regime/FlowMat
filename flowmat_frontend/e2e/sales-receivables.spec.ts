import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Receivables (ADR-057): what the customer owes is shown by age; a payment fills the invoices that fall due first, a share that
// takes more than was received is stopped before it is sent, and the payment goes with the shares named and one request id.
test('sales receivables: what is owed, a payment filling invoices by due date', async ({ page }) => {
  const projectId = 'prj-ar'
  const sent: Record<string, unknown>[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let paid = false
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: 30,
    note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null }
  const invoice = (invoiceId: string, invoiceNumber: string, dueDate: string, total: number, balance: number) => ({
    invoiceId, projectId, invoiceNumber, status: 'issued', taxType: 'taxable', issueDate: '2041-09-05', dueDate, partnerId: 'bakery',
    partnerName: 'Bakery', partnerBusinessNumber: null, partnerRepresentative: null, partnerAddress: null, companyName: 'Mill Works',
    companyBusinessNumber: '123-45-67891', companyRepresentative: null, companyAddress: null, supplyAmount: total / 1.1,
    taxAmount: total - total / 1.1, totalAmount: total, paidAmount: total - balance, balance, note: null, lines: [],
    createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null })
  const owed = (balance: number) => ({ partnerId: 'bakery', partnerName: 'Bakery', invoiced: 3300, received: 3300 - balance, balance,
    unapplied: 0, notDue: 0, days1To30: balance, days31To60: 0, days61To90: 0, over90: 0, openInvoices: paid ? 1 : 2,
    oldestOpenDueDate: '2041-10-05' })
  const payment = { paymentId: 'pay-1', projectId, paymentNumber: 'RCV-0001', status: 'recorded', partnerId: 'bakery',
    partnerName: 'Bakery', receivedOn: '2041-10-20', amount: 2000, allocated: 2000, unapplied: 0, method: 'bank_transfer',
    reference: 'KIM', note: null, allocations: [
      { allocationId: 'al-1', invoiceId: 'inv-1', invoiceNumber: 'INV-0001', amount: 1100, live: true, createdAt: '2041-10-20T09:00:00Z' },
      { allocationId: 'al-2', invoiceId: 'inv-2', invoiceNumber: 'INV-0002', amount: 900, live: true, createdAt: '2041-10-20T09:00:00Z' }],
    createdBy: 'demo-owner', createdAt: '2041-10-20T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/period-closes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && pathname === '/api/sales-invoices') {
      return ok(route, paid ? [invoice('inv-2', 'INV-0002', '2041-10-15', 2200, 1300), invoice('inv-1', 'INV-0001', '2041-10-05', 1100, 0)]
        : [invoice('inv-2', 'INV-0002', '2041-10-15', 2200, 2200), invoice('inv-1', 'INV-0001', '2041-10-05', 1100, 1100)])
    }
    if (method === 'GET' && pathname === '/api/receivables') return ok(route, [owed(paid ? 1300 : 3300)])
    if (method === 'GET' && pathname === '/api/customer-payments') return ok(route, paid ? [payment] : [])
    if (method === 'GET' && pathname === '/api/customer-refunds') return ok(route, [])
    if (method === 'POST' && pathname === '/api/customer-payments') {
      sent.push(request.postDataJSON() as Record<string, unknown>)
      paid = true
      return ok(route, payment)
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/receivables`)
  const owedTable = page.getByRole('table', { name: 'Receivables' })
  await expect(owedTable.getByRole('row', { name: /Bakery/ })).toContainText('3,300', { timeout: 15_000 })

  // Under 1400 px the entry form is opened from the screen's head.
  await page.getByRole('button', { name: 'Record a payment' }).click()
  const form = page.getByRole('form', { name: 'Record a payment' })
  await form.getByRole('combobox', { name: 'Customer', exact: true }).selectOption('bakery')
  await form.getByLabel('Received on').fill('2041-10-20')
  await form.getByLabel('Amount (won)').fill('2,000')
  await expect(form.getByLabel('Amount on INV-0001')).toHaveValue('1100')
  await expect(form.getByLabel('Amount on INV-0002')).toHaveValue('900')
  await form.getByLabel('Amount on INV-0002').fill('1000')
  await form.getByRole('button', { name: 'Record payment' }).click()
  await expect(form.getByRole('alert')).toHaveText('The invoices take 2,100, more than the 2,000 of the payment.')
  expect(sent).toEqual([])
  await form.getByRole('button', { name: 'Fill by due date' }).click()
  await expect(form.getByLabel('Left on no invoice')).toHaveText('On no invoice: 0')
  await form.getByLabel('Payer or memo').fill('KIM')
  await form.getByRole('button', { name: 'Record payment' }).click()
  await expect(form.getByRole('status')).toHaveText('RCV-0001 recorded.')
  expect(sent).toEqual([{ projectId, partnerId: 'bakery', receivedOn: '2041-10-20', amount: 2000, method: 'bank_transfer',
    reference: 'KIM', note: null, allocations: [{ invoiceId: 'inv-1', amount: 1100 }, { invoiceId: 'inv-2', amount: 900 }],
    requestId: expect.any(String) }])

  await expect(owedTable.getByRole('row', { name: /Bakery/ })).toContainText('1,300')
  await expect(page.getByRole('table', { name: 'Payment list' }).getByRole('row', { name: /RCV-0001/ }))
    .toContainText('INV-0001 1,100, INV-0002 900')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
