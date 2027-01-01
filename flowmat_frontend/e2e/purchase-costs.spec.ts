import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { purchaseOrderAnswer, readsPurchaseOrders } from './support/purchaseOrders'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Freight on a received purchase (ADR-117): recorded over its receipts, shown with its split, and taken back with a reason.
// Self-made fixtures.
test('purchase costs: freight is split over the receipts and can be taken back', async ({ page }) => {
  const projectId = 'prj-cost'
  const sent: Record<string, unknown>[] = []
  let cost: Record<string, unknown> | null = null
  const line = (lineId: string, lineNo: number, itemId: string, itemCode: string) => ({ lineId, lineNo, itemId, itemCode, itemName: itemCode,
    unitCode: 'kg', lotTracked: true, quantity: 10, receivedQuantity: 10, remainingQuantity: 0, expectedDate: null, note: null, unitPrice: 1000, lineValue: 10000 })
  const receipt = (receiptId: string, lineId: string, itemCode: string, lotNo: string | null) => ({ receiptId, lineId, itemCode, quantity: 10,
    inventoryId: `i-${receiptId}`, location: 'WH', lotNo, receivedBy: 'demo-owner', receivedAt: '2041-09-05T09:00:00Z' })
  const order = { purchaseOrderId: 'po1', projectId, orderNumber: 'PO-0001', supplierName: 'Mill', status: 'received', expectedDate: null, note: null,
    createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', orderedBy: 'demo-owner', orderedAt: '2041-09-01T09:05:00Z', endedBy: 'demo-owner',
    endedAt: '2041-09-05T09:00:00Z', endReason: null, orderValue: 20000, valueComplete: true,
    lines: [line('l1', 1, 'flour', 'FLOUR'), line('l2', 2, 'salt', 'SALT')], receipts: [receipt('r1', 'l1', 'FLOUR', 'F-1'), receipt('r2', 'l2', 'SALT', null)] }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/purchase-costs')) {
      if (request.method() === 'GET') return ok(route, cost ? [cost] : [])
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push(body)
      cost = pathname.endsWith('/cancel') ? { ...cost, status: 'cancelled', cancelReason: body.reason }
        : { costId: 'c1', costNumber: 'PC-0001', kind: body.kind, vendorName: body.vendorName, incurredOn: body.incurredOn, amount: body.amount,
          basis: body.basis, note: body.note, status: 'recorded', cancelReason: null,
          shares: [{ receiptId: 'r1', orderNumber: 'PO-0001', itemId: 'flour', itemCode: 'FLOUR', lotNo: 'F-1', quantity: 10, amount: 5000 }] }
      return ok(route, cost)
    }
    if (await answerAuth(route, pathname)) return
    if (readsPurchaseOrders(request)) return ok(route, purchaseOrderAnswer(request.url(), [order]))
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Cost', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing`)
  await page.getByRole('table', { name: 'Purchase orders' }).getByRole('button', { name: 'PO-0001' }).click({ timeout: 15_000 })
  const costs = page.getByRole('region', { name: 'Extra costs' })
  await costs.getByRole('button', { name: 'Add an extra cost' }).click()
  await expect(costs.getByText('What a receipt without a LOT bears')).toBeVisible()
  await costs.getByRole('checkbox', { name: /SALT/ }).uncheck()
  await expect(costs.getByText('What a receipt without a LOT bears')).toHaveCount(0)
  await costs.getByLabel('Charged by').fill('Haulier')
  await costs.getByLabel('Date').fill('2041-09-06')
  await costs.getByRole('button', { name: 'Record the cost' }).click()
  await expect(costs.getByRole('alert')).toHaveText('The cost is whole won, more than 0.')
  await costs.getByLabel('Amount before tax').fill('5,000')
  await costs.getByRole('button', { name: 'Record the cost' }).click()
  const row = costs.getByRole('listitem')
  await expect(row).toContainText('PC-0001 · Freight · Haulier · 2041-09-06 · 5,000 won')
  await expect(row).toContainText('PO-0001 FLOUR LOT F-1: 5,000')

  await row.getByRole('button', { name: 'Cancel PC-0001' }).click()
  await row.getByLabel('Reason to cancel').fill('wrong bill')
  await row.getByRole('button', { name: 'Cancel the cost' }).click()
  await expect(row).toContainText('Cancelled: wrong bill')
  await expect(row.getByRole('button')).toHaveCount(0)
  expect(sent).toMatchObject([{ projectId, kind: 'freight', vendorName: 'Haulier', incurredOn: '2041-09-06', amount: 5000, basis: 'value',
    receiptIds: ['r1'] }, { reason: 'wrong bill' }])
})
