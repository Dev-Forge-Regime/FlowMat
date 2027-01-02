import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Buying what a confirmed order is short of (ADR-115): the usual supplier's line is chosen, the quantity can change, someone
// else's purchase is noticed, and what was bought is followed. Self-made fixtures.
test('sales: what an order is short of is drafted to its supplier', async ({ page }) => {
  const projectId = 'prj-buy'
  const sent: { requestId: string; seen: number; lines: unknown[] }[] = []
  let someoneElse = false
  let bought = false
  const order = { salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'confirmed', partnerId: 'bakery', partnerName: 'Bakery',
    customerReference: null, orderDate: '2041-09-01', dueDate: '2041-09-10', note: null, orderValue: 8000,
    lines: [{ lineId: 'ol-1', lineNo: 1, itemId: 'flour', itemCode: 'FLOUR', itemName: 'Flour', unitCode: 'kg', quantity: 20, unitPrice: 400,
      lineValue: 8000, note: null, shippedQuantity: 0, workOrders: [], reservedQuantity: 0, reservations: [] }],
    version: 1, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null, confirmedBy: 'demo-owner',
    confirmedAt: '2041-09-01T10:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null, shipping: 'none' }
  const supplier = (partnerId: string, partnerName: string) => ({ partnerId, projectId, partnerCode: null, partnerName, customer: false,
    supplier: true, active: true, version: 0 })
  const item = { itemId: 'flour', itemCode: 'FLOUR', itemName: 'Flour', unitCode: 'kg', need: 20, fromStock: 2, fromPurchases: 5, toBuy: 13,
    undatedPurchases: 5, supplierId: 'mill', supplierName: 'Mill', unitPrice: 500 }
  const packing = { ...item, itemId: 'box', itemCode: 'BOX', itemName: 'Box', need: 4, fromStock: 0, fromPurchases: 0, toBuy: 4,
    supplierId: null, supplierName: null, unitPrice: null }
  const line = (purchaseOrderId: string, orderNumber: string, status: string) => ({ purchaseOrderId, orderNumber, supplierName: 'Mill', status,
    itemId: 'flour', itemCode: 'FLOUR', askedQuantity: 1, quantity: 15, receivedQuantity: 0, expectedDate: null })
  const answer = () => ({ salesOrderId: 'so-1', orderNumber: 'SO-0001', status: 'confirmed', bought: (someoneElse ? 1 : 0) + (bought ? 1 : 0),
    items: [bought ? { ...item, fromPurchases: 18, toBuy: 0 } : item, packing],
    purchases: [...(someoneElse ? [line('po-1', 'PO-0001', 'cancelled')] : []), ...(bought ? [line('po-2', 'PO-0002', 'draft')] : [])] })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (pathname === '/api/sales-orders/so-1/purchases') {
      if (request.method() === 'GET') return ok(route, answer())
      const body = request.postDataJSON() as typeof sent[number]
      sent.push(body)
      if (sent.length === 1) {
        someoneElse = true
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
          message: 'Someone else has bought for SO-0001 in the meantime. Read it again before buying more.' }) })
      }
      bought = true
      return ok(route, answer())
    }
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') return ok(route, [supplier('mill', 'Mill'), supplier('farm', 'Farm')])
    if (pathname === '/api/sales-orders') return ok(route, [order])
    if (pathname.endsWith('-options')) return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [] })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByRole('button', { name: 'Open SO-0001' }).click()
  const buying = page.getByRole('region', { name: 'Buying' })
  await expect(buying.getByRole('checkbox', { name: 'Buy FLOUR' })).toBeChecked()
  await expect(buying.getByRole('checkbox', { name: 'Buy BOX' })).not.toBeChecked()
  await expect(buying.getByLabel('Supplier of FLOUR')).toHaveValue('mill')
  await expect(buying).toContainText('5 on order is late or has no date')
  await buying.getByLabel('Quantity of BOX to buy').fill('6')
  await buying.getByRole('button', { name: 'Draft purchase orders' }).click()
  await expect(buying.getByRole('alert')).toHaveText('BOX: choose the supplier.')
  await buying.getByLabel('Supplier of BOX').selectOption('farm')
  await buying.getByRole('button', { name: 'Draft purchase orders' }).click()
  await expect(buying.getByRole('alert')).toContainText('Someone else has bought for SO-0001')
  await buying.getByRole('button', { name: 'Read it again' }).click()
  const followed = buying.getByRole('table', { name: 'Bought for this order' })
  await expect(followed.getByRole('row', { name: /PO-0001/ })).toContainText('cancelled')

  await buying.getByLabel('Quantity of FLOUR to buy').fill('15')
  await buying.getByRole('button', { name: 'Draft purchase orders' }).click()
  await expect(followed.getByRole('row', { name: /PO-0002/ })).toContainText('0 of 15')
  await expect(followed.getByRole('link', { name: 'PO-0002' })).toHaveAttribute('href', `/projects/${projectId}/inventory?tab=purchasing&order=po-2`)
  await expect(buying.getByRole('checkbox', { name: 'Buy FLOUR' })).not.toBeChecked()
  expect(sent.map(({ seen, lines }) => ({ seen, lines }))).toEqual([
    { seen: 0, lines: [{ itemId: 'flour', supplierId: 'mill', quantity: 13 }, { itemId: 'box', supplierId: 'farm', quantity: 6 }] },
    { seen: 1, lines: [{ itemId: 'flour', supplierId: 'mill', quantity: 15 }] }])
})
