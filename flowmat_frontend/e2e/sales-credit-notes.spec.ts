import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Credit notes for returns (ADR-070): an invoice's returns that came back for good are listed at its prices; the chosen ones add
// up with tax down; issuing names them with one request id; the invoice then owes less and the credit note can be cancelled.
test('sales credit notes: take a return off an invoice and cancel the credit note', async ({ page }) => {
  const projectId = 'prj-credit'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let state: 'none' | 'issued' | 'cancelled' = 'none'
  const credited = () => (state === 'issued' ? 2200 : 0)
  const invoice = () => ({ invoiceId: 'inv-1', projectId, invoiceNumber: 'INV-0001', status: 'issued', taxType: 'taxable',
    issueDate: '2041-09-05', dueDate: '2041-10-05', partnerId: 'bakery', partnerName: 'Bakery', partnerBusinessNumber: '220-81-62517',
    partnerRepresentative: null, partnerAddress: null, companyName: 'Mill Works', companyBusinessNumber: '123-45-67891',
    companyRepresentative: null, companyAddress: null, supplyAmount: 8000, taxAmount: 800, totalAmount: 8800, paidAmount: 0,
    balance: 8800 - credited(), note: null, lines: [], createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z', cancelledBy: null,
    cancelledAt: null, cancelReason: null, creditedAmount: credited() })
  const candidate = { returnId: 'rt-1', returnNumber: 'RT-0001', returnedOn: '2041-09-06', reason: 'Torn', shipmentNumber: 'SH-0001',
    itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 2, unitPrice: 1000, supplyAmount: 2000 }
  const note = () => ({ creditNoteId: 'cn-1', projectId, creditNumber: 'CN-0001', status: state === 'cancelled' ? 'cancelled' : 'issued',
    invoiceId: 'inv-1', invoiceNumber: 'INV-0001', issueDate: '2041-09-07', partnerId: 'bakery', partnerName: 'Bakery', taxType: 'taxable',
    supplyAmount: 2000, taxAmount: 200, totalAmount: 2200, reason: 'Torn bags', lines: [], createdBy: 'demo-owner',
    createdAt: '2041-09-07T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/partners',
      '/api/sales-invoices/candidates'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === `/api/billing-profiles/${projectId}`) return ok(route, null)
    if (method === 'GET' && pathname === `/api/accounting-profiles/${projectId}`) return ok(route, null)
    if (method === 'GET' && pathname === '/api/sales-invoices') return ok(route, [invoice()])
    if (method === 'GET' && pathname === '/api/sales-invoices/inv-1/credit-candidates') return ok(route, state === 'issued' ? [] : [candidate])
    if (method === 'GET' && pathname === '/api/sales-credit-notes') return ok(route, state === 'none' ? [] : [note()])
    if (method === 'POST' && pathname === '/api/sales-credit-notes') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      state = 'issued'
      return ok(route, note())
    }
    if (method === 'POST' && pathname === '/api/sales-credit-notes/cn-1/cancel') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      state = 'cancelled'
      return ok(route, note())
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing`)
  // The row's less used actions are under More.
  await page.getByRole('button', { name: 'More actions for INV-0001' }).click({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Credit returns on INV-0001' }).click({ timeout: 15_000 })
  const panel = page.getByRole('region', { name: 'Credit notes for INV-0001' })
  const returns = panel.getByRole('group', { name: 'Returns to credit' })
  await returns.getByLabel('RT-0001 · SH-0001 · BREAD · 2 ea · 2,000').check()
  await expect(returns.getByLabel('Credit amounts')).toHaveText('Supply 2,000 · Tax 200 · Total 2,200')
  await returns.getByLabel('Issue date').fill('2041-09-07')
  await returns.getByRole('button', { name: 'Issue credit note' }).click()
  await expect(panel.getByRole('alert')).toHaveText('Say why the invoice is reduced.')
  await returns.getByLabel('Reason').fill('Torn bags')
  await returns.getByRole('button', { name: 'Issue credit note' }).click()

  await expect(panel.getByRole('table', { name: 'Credit notes' })).toContainText('CN-0001')
  await expect(page.getByRole('table', { name: 'Invoices' }).getByRole('row').nth(1)).toContainText('6,600')
  expect(sent[0]).toEqual({ path: '/api/sales-credit-notes', body: { invoiceId: 'inv-1', returnIds: ['rt-1'], issueDate: '2041-09-07',
    reason: 'Torn bags', requestId: expect.any(String) } })

  await panel.getByLabel('Reason to cancel CN-0001').fill('Wrong price')
  await panel.getByRole('button', { name: 'Cancel credit note' }).click()
  await expect(panel.getByRole('table', { name: 'Credit notes' })).toContainText('Cancelled')
  expect(sent[1]).toEqual({ path: '/api/sales-credit-notes/cn-1/cancel', body: { reason: 'Wrong price' } })
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
