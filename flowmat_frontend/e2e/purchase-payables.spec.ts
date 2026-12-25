import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Payables (ADR-058): a supplier's receipts are chosen at their order prices, one with no price cannot be, the supplier's total is
// checked before it is sent, and a payment fills the supplier invoice that falls due first.
test('purchase payables: supplier invoice from receipts, a payment, what is owed', async ({ page }) => {
  const projectId = 'prj-ap'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let recorded = false
  let paid = false
  const supplier = { partnerId: 'mill', projectId, partnerCode: null, partnerName: 'Mill Co', customer: false, supplier: true,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: 30,
    note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null }
  const receipt = (receiptId: string, quantity: number, supplyAmount: number | null) => ({ receiptId, purchaseOrderId: 'po-1',
    orderNumber: supplyAmount == null ? 'PO-0002' : 'PO-0001', lineNo: 1, itemCode: supplyAmount == null ? 'SUGAR' : 'FLOUR',
    itemName: 'x', unitCode: 'kg', quantity, unitPrice: supplyAmount == null ? null : 1234.5, supplyAmount, lotNo: null,
    receivedOn: '2041-09-03', returnedOnLine: 0 })
  const invoice = { invoiceId: 'pin-1', projectId, invoiceNumber: 'PIN-0001', status: 'recorded', taxType: 'taxable',
    issueDate: '2041-09-05', dueDate: '2041-10-05', partnerId: 'mill', partnerName: 'Mill Co', partnerBusinessNumber: null,
    supplierInvoiceNumber: 'T-1', supplyAmount: 12345, taxAmount: 1234, totalAmount: 13579, paidAmount: 0, balance: 13579, note: null,
    lines: [], createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }
  const owed = (balance: number) => ({ partnerId: 'mill', partnerName: 'Mill Co', invoiced: 13579, paid: 13579 - balance, balance,
    unapplied: 0, notDue: balance, days1To30: 0, days31To60: 0, days61To90: 0, over90: 0, openInvoices: 1, oldestOpenDueDate: '2041-10-05' })
  const payment = { paymentId: 'pay-1', projectId, paymentNumber: 'PAY-0001', status: 'recorded', partnerId: 'mill', partnerName: 'Mill Co',
    paidOn: '2041-09-20', amount: 10000, allocated: 10000, unapplied: 0, method: 'bank_transfer', reference: null, note: null,
    allocations: [{ allocationId: 'al-1', invoiceId: 'pin-1', invoiceNumber: 'PIN-0001', amount: 10000, live: true,
      createdAt: '2041-09-20T09:00:00Z' }],
    createdBy: 'demo-owner', createdAt: '2041-09-20T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/period-closes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [supplier])
    if (method === 'GET' && pathname === '/api/purchase-invoices/candidates') {
      return ok(route, recorded ? [receipt('r3', 3, null)] : [receipt('r1', 4, 4938), receipt('r2', 6, 7407), receipt('r3', 3, null)])
    }
    if (method === 'GET' && pathname === '/api/purchase-invoices') {
      return ok(route, recorded ? [{ ...invoice, paidAmount: paid ? 10000 : 0, balance: paid ? 3579 : 13579 }] : [])
    }
    if (method === 'GET' && pathname === '/api/purchase-invoices/unbilled') return ok(route, [])
    if (method === 'GET' && pathname === '/api/payables') return ok(route, recorded ? [owed(paid ? 3579 : 13579)] : [])
    if (method === 'GET' && pathname === '/api/supplier-payments') return ok(route, paid ? [payment] : [])
    if (method === 'GET' && pathname === '/api/supplier-refunds') return ok(route, [])
    if (method === 'POST' && pathname === '/api/purchase-invoices') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      recorded = true
      return ok(route, invoice)
    }
    if (method === 'POST' && pathname === '/api/supplier-payments') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      paid = true
      return ok(route, payment)
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/payables`)
  await expect(page.getByText('Nothing is owed to suppliers.')).toBeVisible({ timeout: 15_000 })

  // Under 1400 px the entry form is opened from the screen's head.
  await page.getByRole('button', { name: 'Record an invoice or payment' }).click()
  const bill = page.getByRole('form', { name: 'Record a supplier invoice' })
  await bill.getByRole('combobox', { name: 'Supplier', exact: true }).selectOption('mill')
  await expect(bill.getByLabel(/PO-0002/)).toBeDisabled()
  await bill.getByLabel(/PO-0001 · FLOUR · 4/).check()
  await bill.getByLabel(/PO-0001 · FLOUR · 6/).check()
  await expect(bill.getByLabel('Invoice amounts')).toHaveText('Supply 12,345 · Tax 1,234 · Total 13,579')
  await bill.getByLabel('Issue date').fill('2041-09-05')
  await bill.getByLabel("Supplier's invoice number").fill('T-1')
  await bill.getByLabel("Supplier's total").fill('13,580')
  await bill.getByRole('button', { name: 'Record supplier invoice' }).click()
  await expect(bill.getByRole('alert')).toHaveText("The supplier's total 13,580 is not the 13,579 the receipts work out to.")
  expect(sent).toEqual([])
  await bill.getByLabel("Supplier's total").fill('13579')
  await bill.getByRole('button', { name: 'Record supplier invoice' }).click()
  await expect(bill.getByRole('status')).toHaveText('PIN-0001 recorded.')
  expect(sent[0]).toEqual({ path: '/api/purchase-invoices', body: { projectId, partnerId: 'mill', receiptIds: ['r1', 'r2'],
    issueDate: '2041-09-05', taxType: 'taxable', supplierInvoiceNumber: 'T-1', supplierTotal: 13579, note: null,
    requestId: expect.any(String) } })
  const owedTable = page.getByRole('table', { name: 'Payables' })
  await expect(owedTable.getByRole('row', { name: /Mill Co/ })).toContainText('13,579')

  const pay = page.getByRole('form', { name: 'Record a payment to a supplier' })
  await pay.getByRole('combobox', { name: 'Supplier', exact: true }).selectOption('mill')
  await pay.getByLabel('Paid on').fill('2041-09-20')
  await pay.getByLabel('Amount (won)').fill('10000')
  await expect(pay.getByLabel('Amount on PIN-0001')).toHaveValue('10000')
  await expect(pay.getByRole('combobox', { name: 'Method' }).getByRole('option', { name: 'Offset' })).toHaveCount(1)
  await pay.getByRole('button', { name: 'Record supplier payment' }).click()
  await expect(pay.getByRole('status')).toHaveText('PAY-0001 recorded.')
  expect(sent[1]).toEqual({ path: '/api/supplier-payments', body: { projectId, partnerId: 'mill', paidOn: '2041-09-20', amount: 10000,
    method: 'bank_transfer', reference: null, note: null, allocations: [{ invoiceId: 'pin-1', amount: 10000 }],
    requestId: expect.any(String) } })
  await expect(owedTable.getByRole('row', { name: /Mill Co/ })).toContainText('3,579')
  await expect(page.getByRole('table', { name: 'Supplier payment list' }).getByRole('row', { name: /PAY-0001/ })).toContainText('PIN-0001 10,000')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
