import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { purchaseOrderAnswer, readsPurchaseOrders } from './support/purchaseOrders'

/** Purchase orders a page at a time, searched on the server (docs/domain/purchasing.md PO53), mocked. */
test.use({ timezoneId: 'UTC' })

test('orders load a page at a time and are found wherever they are', async ({ page }) => {
  const projectId = 'prj-po-pages'
  const number = (at: number) => `PO-${String(at).padStart(4, '0')}`
  // 230 orders, the newest first; the oldest one is the only one from Salt Works.
  const orders = Array.from({ length: 230 }, (_, index) => 230 - index).map((at) => ({ purchaseOrderId: `po${at}`, projectId,
    orderNumber: number(at), supplierName: at === 1 ? 'Salt Works' : 'Mill Co', status: at > 225 ? 'ordered' : 'received', expectedDate: null,
    note: null, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', orderedBy: 'demo-owner', orderedAt: '2041-09-01T09:05:00Z',
    endedBy: null, endedAt: null, endReason: null, orderValue: 0, valueComplete: true, dateChanges: [], returns: [], receipts: [],
    lines: [{ lineId: `l${at}`, lineNo: 1, itemId: 'flour', itemCode: 'FLOUR', itemName: 'flour', unitCode: 'kg', lotTracked: false, quantity: 1,
      receivedQuantity: 1, remainingQuantity: 0, expectedDate: null, note: null, unitPrice: null, lineValue: null }] }))
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname, search } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    if (readsPurchaseOrders(request)) {
      reads.push(pathname + search)
      return ok(route, purchaseOrderAnswer(request.url(), orders))
    }
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Pages', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Pages', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  // An address opens an order that is on no loaded page.
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing&order=po2`)
  await expect(page.getByRole('region', { name: 'Purchase order PO-0002' })).toBeVisible({ timeout: 15_000 })
  const rows = page.getByRole('table', { name: 'Purchase orders' }).getByRole('row')
  await expect(rows).toHaveCount(101)
  await expect(page.getByText('The newest 100 are shown; there are more.')).toBeVisible()
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(rows).toHaveCount(201)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(rows).toHaveCount(231)
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)

  // The search and the status look at every order, and the open one stays open.
  await page.getByLabel('Search purchase orders').fill('salt')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(1)).toContainText('PO-0001')
  await expect(page.getByRole('region', { name: 'Purchase order PO-0002' })).toBeVisible()
  await page.getByLabel('Search purchase orders').fill('nothing like it')
  await expect(page.getByText('No purchase orders match.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear the filter' }).click()
  await expect(rows).toHaveCount(231)
  await page.getByLabel('Purchase order status').selectOption('ordered')
  await expect(rows).toHaveCount(6)

  // No other place that uses purchase orders asks for every one of them either.
  for (const tab of ['stock', 'lots', 'quality', 'overview']) {
    await page.goto(tab === 'overview' ? `/projects/${projectId}/overview` : `/projects/${projectId}/inventory?tab=${tab}`)
    await page.waitForLoadState('networkidle')
  }
  expect(reads.some((one) => one.includes('supplier-summary'))).toBe(true)
  expect(reads.filter((one) => one.startsWith('/api/purchase-orders?') && !one.includes('status='))).toEqual([])
})
