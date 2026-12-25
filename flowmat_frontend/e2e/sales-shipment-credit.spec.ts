import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// 여신 한도를 넘긴 고객에게 출하(ADR-074): 서버가 409로 막으면 화면이 금액을 보여 주고, 이유를 적어야 보낸다. 다시 보낼 때도
// 같은 request id를 쓴다.
test('sales shipment credit: shipping to a customer over its limit takes a reason', async ({ page }) => {
  const projectId = 'prj-ship'
  const sent: Record<string, unknown>[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let shipped = false
  const orderLine = { lineId: 'ol-1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 8,
    unitPrice: 1000, lineValue: 8000, note: null }
  const order = () => ({ salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'confirmed', partnerId: 'bakery',
    partnerName: 'Bakery', customerReference: 'PO-7', orderDate: '2041-09-01', dueDate: null, note: null, orderValue: 8000,
    lines: [{ ...orderLine, shippedQuantity: shipped ? 8 : 0 }], version: 1, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z',
    updatedBy: null, updatedAt: null, confirmedBy: 'demo-owner', confirmedAt: '2041-09-01T10:00:00Z', cancelledBy: null,
    cancelledAt: null, cancelReason: null, shipping: shipped ? 'full' : 'none' })
  const stock = [
    { inventoryId: 'soon', location: 'B1', lotId: 'lot-s', lotNo: 'SOON', expiryDate: '2041-10-01', availableQuantity: 5 },
    { inventoryId: 'late', location: 'A1', lotId: 'lot-l', lotNo: 'LATE', expiryDate: '2041-11-01', availableQuantity: 5 },
  ]
  const shipment = { shipmentId: 'sh-1', projectId, shipmentNumber: 'SH-0001', status: 'shipped', salesOrderId: 'so-1', orderNumber: 'SO-0001',
    partnerId: 'bakery', partnerName: 'Bakery', customerReference: 'PO-7', shippedOn: '2041-09-02', note: null, shipmentValue: 8000,
    lines: [
      { lineId: 'sl-1', lineNo: 1, orderLineId: 'ol-1', itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
        inventoryId: 'soon', lotNo: 'SOON', location: 'B1', quantity: 5, unitPrice: 1000, lineValue: 5000 },
      { lineId: 'sl-2', lineNo: 2, orderLineId: 'ol-1', itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
        inventoryId: 'late', lotNo: 'LATE', location: 'A1', quantity: 3, unitPrice: 1000, lineValue: 3000 }],
    createdBy: 'demo-owner', createdAt: '2041-09-02T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null,
    creditOverrideReason: 'Paid by cheque today' }
  const partner = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: '220-81-62517', representative: 'Kim', contactName: null, phone: null, email: null, address: '1 Mill Road',
    paymentTermsDays: null, note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z',
    updatedBy: null, updatedAt: null }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Mill Works', ownerId: 'demo-owner' }])
    if (method === 'GET' && ['/api/organizations', '/api/notifications', '/api/items', '/api/workflows'].includes(pathname)) return ok(route, [])
    // Nothing came back here (ADR-069).
    if (method === 'GET' && pathname === '/api/sales-returns') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [partner])
    if (method === 'GET' && pathname === '/api/partners/bakery') return ok(route, partner)
    // No company details yet: the note names the project (ADR-056 decision 2).
    if (method === 'GET' && pathname === `/api/billing-profiles/${projectId}`) return ok(route, null)
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [order()])
    // Nothing is left to plan here (ADR-065).
    // Nothing to hold here (ADR-066).
    if (method === 'GET' && /^\/api\/sales-orders\/[^/]+\/reservation-options$/.test(pathname)) {
      return ok(route, { salesOrderId: pathname.split('/')[3], orderNumber: 'SO-0001', lines: [] })
    }
    if (method === 'GET' && pathname === '/api/sales-order-plan-suggestions') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/shipping-options') {
      return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [{ orderLineId: 'ol-1', lineNo: 1, itemId: 'bread',
        itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', orderedQuantity: 8, shippedQuantity: shipped ? 8 : 0,
        remainingQuantity: shipped ? 0 : 8, stock: shipped ? [] : stock,
        suggested: shipped ? [] : [{ inventoryId: 'soon', quantity: 5 }, { inventoryId: 'late', quantity: 3 }] }] })
    }
    if (method === 'GET' && pathname === '/api/sales-shipments') return ok(route, shipped ? [shipment] : [])
    if (method === 'GET' && pathname === '/api/sales-shipments/sh-1') return ok(route, shipment)
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/credit') {
      return ok(route, { salesOrderId: 'so-1', partnerId: 'bakery', creditLimit: 10000, owed: 4000, openOrders: 0, thisOrder: 8800,
        total: 12800, over: true })
    }
    if (method === 'POST' && pathname === '/api/sales-shipments') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push(body)
      if (!body.overCreditLimit) {
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
          message: 'Bakery owes 12,800 won with its open orders, over its credit limit of 10,000 won; ship with a reason, or wait for payment.' }) })
      }
      shipped = true
      return ok(route, shipment)
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByRole('button', { name: 'Open SO-0001' }).click({ timeout: 15_000 })
  const panel = page.getByRole('region', { name: 'Shipping' })
  await panel.getByLabel('Shipped on').fill('2041-09-02')
  await panel.getByRole('button', { name: 'Ship', exact: true }).click()

  // 막힘: 서버의 이유와 고객이 얼마를 넘는지.
  await expect(panel.getByRole('alert')).toContainText('over its credit limit of 10,000 won')
  const credit = panel.getByRole('group', { name: 'Credit limit' })
  await expect(credit).toContainText('Bakery owes 12,800 won with its open orders, over its credit limit of 10,000 won.')
  await expect(credit.getByRole('button', { name: 'Ship over the limit' })).toBeDisabled()
  await credit.getByLabel('Reason to ship anyway').fill(' Paid by cheque today ')
  await credit.getByRole('button', { name: 'Ship over the limit' }).click()
  await expect(panel.getByText('Everything on this order has shipped.')).toBeVisible()
  await expect(panel.getByRole('table', { name: 'Shipments' }).getByRole('row', { name: /SH-0001/ })).toContainText('Shipped · over the credit limit')

  expect(sent).toHaveLength(2)
  expect(sent[1]).toEqual({ ...sent[0], overCreditLimit: true, creditReason: 'Paid by cheque today' })
  expect(sent[0]).not.toHaveProperty('overCreditLimit')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
