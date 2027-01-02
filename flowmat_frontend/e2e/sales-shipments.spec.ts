import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Shipping a confirmed order (ADR-054): the picks start from the suggestion, earliest expiry first; more than is left is stopped
// before it is sent; the shipment is sent with one request id; its delivery note shows the customer and the lines.
test('sales shipments: ship from suggested stock and print the delivery note', async ({ page }) => {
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
    createdBy: 'demo-owner', createdAt: '2041-09-02T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }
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
    if (method === 'POST' && pathname === '/api/sales-shipments') {
      sent.push(request.postDataJSON() as Record<string, unknown>)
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
  const line = panel.getByRole('group', { name: 'Ship line 1' })
  await expect(line.getByLabel('Line 1 stock 1')).toHaveValue('soon')
  await expect(line.getByLabel('Line 1 stock 1').locator('option:checked')).toHaveText('B1 · LOT SOON · until 2041-10-01 · 5 available')
  await expect(line.getByLabel('Line 1 quantity 2')).toHaveValue('3')

  // More than is left is stopped before it is sent.
  await line.getByLabel('Line 1 quantity 2').fill('4')
  await panel.getByRole('button', { name: 'Ship', exact: true }).click()
  await expect(panel.getByRole('alert')).toHaveText('Line 1: only 8 is left to ship.')
  expect(sent).toEqual([])

  await line.getByLabel('Line 1 quantity 2').fill('3')
  await panel.getByLabel('Shipped on').fill('2041-09-02')
  await panel.getByRole('button', { name: 'Ship', exact: true }).click()
  await expect(panel.getByText('Everything on this order has shipped.')).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0]).toEqual({ salesOrderId: 'so-1', shippedOn: '2041-09-02', note: null, requestId: expect.any(String),
    lines: [{ orderLineId: 'ol-1', inventoryId: 'soon', quantity: 5 }, { orderLineId: 'ol-1', inventoryId: 'late', quantity: 3 }] })
  await expect(page.getByRole('table', { name: 'Sales orders' }).getByRole('row', { name: /SO-0001/ })).toContainText('Confirmed · shipped')
  const shipments = panel.getByRole('table', { name: 'Shipments' })
  await expect(shipments.getByRole('row', { name: /SH-0001/ })).toContainText('Shipped')

  await shipments.getByRole('link', { name: 'Delivery note' }).click()
  await expect(page.getByRole('heading', { name: 'Delivery note' })).toBeVisible()
  const facts = page.getByRole('definition')
  await expect(facts).toContainText(['SH-0001', 'SO-0001', 'PO-7', '2041-09-02', 'Mill Works', 'Bakery', '220-81-62517', 'Kim', '1 Mill Road'])
  const lines = page.getByRole('table', { name: 'Delivery note lines' })
  await expect(lines.getByRole('row')).toHaveCount(4)
  await expect(lines.getByRole('row').nth(1).getByRole('cell')).toHaveText(['1', 'BREAD · Bread', '5', 'ea', '1,000', '5,000', 'SOON'])
  await expect(lines.getByRole('row').last()).toContainText('8,000')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
  await expectAccessible(page)
})
