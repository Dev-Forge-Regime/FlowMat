import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Customer returns (ADR-069): a shipped line lists what can come back; a return names the line, the quantity, a reason and whether
// it is sent again, with one request id; the order then lists it and it can be cancelled with a reason.
test('sales returns: take part of a shipment back and cancel the return', async ({ page }) => {
  const projectId = 'prj-return'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let status: 'none' | 'returned' | 'cancelled' = 'none'
  const order = { salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'confirmed', partnerId: 'bakery',
    partnerName: 'Bakery', customerReference: null, orderDate: '2041-09-01', dueDate: null, note: null, orderValue: 6000,
    lines: [{ lineId: 'ol-1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 6,
      unitPrice: 1000, lineValue: 6000, note: null, shippedQuantity: 6, workOrders: [], reservedQuantity: 0, reservations: [] }],
    version: 1, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null, confirmedBy: 'demo-owner',
    confirmedAt: '2041-09-01T10:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null, shipping: 'full' }
  const shipment = { shipmentId: 'sh-1', projectId, shipmentNumber: 'SH-0001', status: 'shipped', salesOrderId: 'so-1',
    orderNumber: 'SO-0001', partnerId: 'bakery', partnerName: 'Bakery', customerReference: null, shippedOn: '2041-09-02', note: null,
    shipmentValue: 6000, lines: [{ lineId: 'sl-1', lineNo: 1, orderLineId: 'ol-1', itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread',
      unitCode: 'ea', inventoryId: 'inv-1', lotNo: 'L7', location: 'FG-1', quantity: 6, unitPrice: 1000, lineValue: 6000 }],
    createdBy: 'demo-owner', createdAt: '2041-09-02T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }
  const returned = () => ({ returnId: 'rt-1', projectId, returnNumber: 'RT-0001', status, salesOrderId: 'so-1', orderNumber: 'SO-0001',
    shipmentId: 'sh-1', shipmentNumber: 'SH-0001', shipmentLineId: 'sl-1', orderLineId: 'ol-1', itemId: 'bread', itemCode: 'BREAD',
    itemName: 'Bread', unitCode: 'ea', inventoryId: 'inv-1', lotNo: 'L7', location: 'FG-1', quantity: 2, replace: true,
    returnedOn: '2041-09-05', reason: 'Torn bag', createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z', cancelledBy: null,
    cancelledAt: null, cancelReason: status === 'cancelled' ? 'Kept it' : null })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/items', '/api/partners',
      '/api/sales-order-plan-suggestions', '/api/plan-targets'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [order])
    if (method === 'GET' && pathname === '/api/sales-shipments') return ok(route, [shipment])
    if (method === 'GET' && pathname === '/api/sales-returns') return ok(route, status === 'none' ? [] : [returned()])
    if (method === 'GET' && /^\/api\/sales-orders\/so-1\/(shipping|reservation)-options$/.test(pathname)) {
      return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [] })
    }
    if (method === 'POST' && pathname === '/api/sales-returns') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      status = 'returned'
      return ok(route, returned())
    }
    if (method === 'POST' && pathname === '/api/sales-returns/rt-1/cancel') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      status = 'cancelled'
      return ok(route, returned())
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByRole('button', { name: 'Open SO-0001' }).click({ timeout: 15_000 })
  const panel = page.getByRole('region', { name: 'Returns' })
  const take = panel.getByRole('group', { name: 'Take back' })
  await take.getByLabel('Shipped line').selectOption({ label: 'SH-0001 · BREAD · LOT L7 · 6 can come back' })
  await take.getByLabel('Quantity').fill('7')
  await take.getByRole('button', { name: 'Record return' }).click()
  await expect(panel.getByRole('alert')).toHaveText('Only 6 can come back.')
  await take.getByLabel('Quantity').fill('2')
  await take.getByLabel('Returned on').fill('2041-09-05')
  await take.getByLabel('Reason').fill('Torn bag')
  await take.getByLabel('Send it again (left to ship once more)').check()
  await take.getByRole('button', { name: 'Record return' }).click()

  const list = panel.getByRole('table', { name: 'Returns of SO-0001' })
  await expect(list).toContainText('RT-0001 · SH-0001')
  await expect(list).toContainText('2 · to send again')
  expect(sent[0]).toEqual({ path: '/api/sales-returns', body: { shipmentLineId: 'sl-1', quantity: 2, location: null, replace: true,
    returnedOn: '2041-09-05', reason: 'Torn bag', requestId: expect.any(String) } })

  await list.getByLabel('Reason to cancel RT-0001').fill('Kept it')
  // At 1280px the button stays inside the form's column, with nothing to push sideways.
  expect(await list.getByRole('button', { name: 'Cancel return' }).evaluate((button) =>
    button.getBoundingClientRect().right <= button.closest('.ui-scroll-x')!.getBoundingClientRect().right + 1)).toBe(true)
  await list.getByRole('button', { name: 'Cancel return' }).click()
  await expect(list).toContainText('Cancelled')
  expect(sent[1]).toEqual({ path: '/api/sales-returns/rt-1/cancel', body: { reason: 'Kept it' } })
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
