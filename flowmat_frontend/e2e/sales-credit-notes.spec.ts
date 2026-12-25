import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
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
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/partners',
      '/api/sales-invoices/candidates'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/period-closes') return ok(route, [])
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
  await page.getByRole('button', { name: 'Credit note on INV-0001' }).click({ timeout: 15_000 })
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

// A paid invoice's return (ADR-092): the preview says which payment comes off, the same request releases it and credits, and the
// money is offered for a refund, which is not made by itself.
test('sales credit notes: release a payment to credit a paid invoice', async ({ page }) => {
  const projectId = 'prj-release'
  const sent: Record<string, unknown>[] = []
  let issued = false
  const invoice = () => ({ invoiceId: 'inv-1', projectId, invoiceNumber: 'INV-0001', status: 'issued', taxType: 'taxable',
    issueDate: '2041-09-05', dueDate: '2041-10-05', partnerId: 'bakery', partnerName: 'Bakery', partnerBusinessNumber: null,
    partnerRepresentative: null, partnerAddress: null, companyName: 'Mill Works', companyBusinessNumber: null,
    companyRepresentative: null, companyAddress: null, supplyAmount: 8000, taxAmount: 800, totalAmount: 8800,
    paidAmount: issued ? 6600 : 8800, balance: 0, note: null, lines: [], createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z',
    cancelledBy: null, cancelledAt: null, cancelReason: null, creditedAmount: issued ? 2200 : 0 })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === `/api/billing-profiles/${projectId}` || pathname === `/api/accounting-profiles/${projectId}`) return ok(route, null)
    if (pathname === '/api/sales-invoices') return ok(route, [invoice()])
    if (pathname === '/api/sales-invoices/inv-1/credit-candidates') return ok(route, issued ? [] : [{ returnId: 'rt-1',
      returnNumber: 'RT-0001', returnedOn: '2041-09-06', reason: 'Torn', shipmentNumber: 'SH-0001', itemCode: 'BREAD',
      itemName: 'Bread', unitCode: 'ea', quantity: 2, unitPrice: 1000, supplyAmount: 2000 }])
    if (pathname === '/api/sales-credit-notes/preview') return ok(route, { supplyAmount: 2000, taxAmount: 200, totalAmount: 2200,
      owed: 0, shortfall: 2200, releasable: true, releases: [{ paymentId: 'pay-1', paymentNumber: 'RCV-0001',
        receivedOn: '2041-09-05', onInvoice: 8800, amount: 2200 }] })
    if (pathname === '/api/sales-credit-notes' && request.method() === 'POST') {
      sent.push(request.postDataJSON() as Record<string, unknown>)
      issued = true
      return ok(route, {})
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing`)
  await page.getByRole('button', { name: 'More actions for INV-0001' }).click({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Credit note on INV-0001' }).click()
  const panel = page.getByRole('region', { name: 'Credit notes for INV-0001' })
  await panel.getByLabel(/^RT-0001/).check()
  const plan = panel.getByRole('group', { name: 'Payments to release' })
  await expect(plan).toContainText('RCV-0001 of 2041-09-05: 2,200 of the 8,800 on this invoice')
  await expect(plan).toContainText('Nothing is refunded by itself.')
  expect(sent).toEqual([])
  await panel.getByLabel('Reason').fill('Torn bags')
  await panel.getByRole('button', { name: 'Release payments and issue credit note' }).click()
  await expect(panel.getByRole('status')).toContainText('2,200 is now on no invoice.')
  await expect(panel.getByRole('link', { name: 'Refund it or put it on another invoice in Receivables' }))
    .toHaveAttribute('href', `/projects/${projectId}/billing/receivables`)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ invoiceId: 'inv-1', returnIds: ['rt-1'], releases: [{ paymentId: 'pay-1', amount: 2200 }] })
})
