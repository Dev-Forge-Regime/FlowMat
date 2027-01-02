import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Holding stock for a confirmed order (ADR-066): the LOT the line's work order made is offered first and marked; holding sends the
// suggested picks with one request id; the order then lists what it holds, its shipment offers that stock first, and releasing
// gives it back.
test('sales reservations: hold the LOT made for a line, ship it first, release it', async ({ page }) => {
  const projectId = 'prj-hold'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let held = false
  const order = () => ({ salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'confirmed', partnerId: 'bakery',
    partnerName: 'Bakery', customerReference: null, orderDate: '2041-09-01', dueDate: '2041-09-10', note: null, orderValue: 8000,
    lines: [{ lineId: 'ol-1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 8,
      unitPrice: 1000, lineValue: 8000, note: null, shippedQuantity: 0, workOrders: [], reservedQuantity: held ? 5 : 0,
      reservations: held ? [{ reservationId: 'res-1', inventoryId: 'made', lotId: 'lot-m', lotNo: 'M7', location: 'B1', heldQuantity: 5 }] : [] }],
    version: 1, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null, confirmedBy: 'demo-owner',
    confirmedAt: '2041-09-01T10:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null, shipping: 'none' })
  const holdOptions = () => ({ salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [{ orderLineId: 'ol-1', lineNo: 1, itemId: 'bread',
    itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', orderedQuantity: 8, shippedQuantity: 0, heldQuantity: held ? 5 : 0,
    leftToReserve: held ? 3 : 8,
    stock: held
      ? [{ inventoryId: 'old', location: 'A1', lotId: 'lot-o', lotNo: 'O2', expiryDate: '2041-09-20', availableQuantity: 5, madeForLine: false }]
      : [{ inventoryId: 'made', location: 'B1', lotId: 'lot-m', lotNo: 'M7', expiryDate: null, availableQuantity: 5, madeForLine: true },
        { inventoryId: 'old', location: 'A1', lotId: 'lot-o', lotNo: 'O2', expiryDate: '2041-09-20', availableQuantity: 5, madeForLine: false }],
    suggested: held ? [{ inventoryId: 'old', quantity: 3 }] : [{ inventoryId: 'made', quantity: 5 }, { inventoryId: 'old', quantity: 3 }] }] })
  const shipOptions = () => ({ salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [{ orderLineId: 'ol-1', lineNo: 1, itemId: 'bread',
    itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', orderedQuantity: 8, shippedQuantity: 0, remainingQuantity: 8,
    stock: [...(held ? [{ inventoryId: 'made', location: 'B1', lotId: 'lot-m', lotNo: 'M7', expiryDate: null, availableQuantity: 5, heldForLine: 5 }] : []),
      { inventoryId: 'old', location: 'A1', lotId: 'lot-o', lotNo: 'O2', expiryDate: '2041-09-20', availableQuantity: 5, heldForLine: 0 }],
    suggested: held ? [{ inventoryId: 'made', quantity: 5 }, { inventoryId: 'old', quantity: 3 }] : [{ inventoryId: 'old', quantity: 5 }] }] })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/items', '/api/sales-shipments',
      '/api/partners', '/api/sales-order-plan-suggestions'].includes(pathname)) return ok(route, [])
    // Nothing came back here (ADR-069).
    if (method === 'GET' && pathname === '/api/sales-returns') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [order()])
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/reservation-options') return ok(route, holdOptions())
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/shipping-options') return ok(route, shipOptions())
    if (method === 'GET' && pathname === '/api/plan-targets') return ok(route, [])
    if (method === 'POST' && pathname === '/api/sales-order-reservations') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      held = true
      return ok(route, order())
    }
    if (method === 'POST' && pathname === '/api/sales-order-reservations/res-1/release') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      held = false
      return ok(route, order())
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByRole('button', { name: 'Open SO-0001' }).click({ timeout: 15_000 })
  const panel = page.getByRole('region', { name: 'Held stock' })
  const line = panel.getByRole('group', { name: 'Hold for line 1' })
  await expect(line).toContainText('Line 1: BREAD · Bread — 8 can still be held')
  await expect(line.getByLabel('Line 1 stock to hold 1').locator('option:checked')).toHaveText('B1 · LOT M7 · 5 available · made for this line')
  await expect(line.getByLabel('Line 1 quantity to hold 1')).toHaveValue('5')
  // Only the LOT made for the line is held this time.
  await line.getByRole('button', { name: 'Remove stock to hold 2 of line 1' }).click()
  await panel.getByRole('button', { name: 'Hold stock' }).click()

  await expect(panel.getByRole('list', { name: 'Stock held for SO-0001' })).toContainText('Line 1 · BREAD · B1 · LOT M7 · 5 held')
  expect(sent[0]).toEqual({ path: '/api/sales-order-reservations', body: { salesOrderId: 'so-1', requestId: expect.any(String),
    lines: [{ orderLineId: 'ol-1', inventoryId: 'made', quantity: 5 }] } })
  await expect(panel.getByRole('group', { name: 'Hold for line 1' })).toContainText('3 can still be held')

  // The shipment offers the held stock first.
  const shipping = page.getByRole('region', { name: 'Shipping' })
  await expect(shipping.getByLabel('Line 1 stock 1').locator('option:checked')).toHaveText('B1 · LOT M7 · 5 available · 5 held for this line')

  // What was typed stays when releasing reads the choices again.
  await shipping.getByLabel('Line 1 quantity 1').fill('2')
  await panel.getByRole('group', { name: 'Hold for line 1' }).getByLabel('Line 1 quantity to hold 1').fill('1')
  await panel.getByRole('button', { name: 'Release 5 of line 1 LOT M7' }).click()
  await expect(panel.getByRole('list', { name: 'Stock held for SO-0001' })).toHaveCount(0)
  expect(sent[1]).toEqual({ path: '/api/sales-order-reservations/res-1/release', body: { reason: null } })
  await expect(panel.getByRole('group', { name: 'Hold for line 1' })).toContainText('8 can still be held')
  await expect(panel.getByLabel('Line 1 quantity to hold 1')).toHaveValue('1')
  await expect(shipping.getByLabel('Line 1 stock 1').locator('option')).not.toContainText(['5 held for this line'])
  await expect(shipping.getByLabel('Line 1 quantity 1')).toHaveValue('2')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
