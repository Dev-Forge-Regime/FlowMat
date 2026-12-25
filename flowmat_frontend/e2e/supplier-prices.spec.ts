import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { EMPTY_SUMMARY, purchaseOrderAnswer, readsPurchaseOrders } from './support/purchaseOrders'

/** An item's prices compared across suppliers and over time, from the orders placed (docs/domain/purchasing.md PO49), mocked. */
test.use({ timezoneId: 'UTC' })

test('an item shows what each supplier was paid for it', async ({ page }) => {
  const projectId = 'prj-supplier-prices'
  // What the server works out from every order placed.
  const summary = () => ({ ...EMPTY_SUMMARY, pricedItems: [{ itemId: 'flour', itemCode: 'FLOUR' }] })
  const prices = {
    suppliers: [
      { supplierName: 'Salt Works', lastPrice: 2.2, lastDate: '2041-09-05', lastOrder: 'PO-0002', lowestPrice: 2.2, orders: 1 },
      { supplierName: 'Mill Co', lastPrice: 2.7, lastDate: '2041-09-10', lastOrder: 'PO-0003', lowestPrice: 2.5, orders: 2 },
    ],
    history: [
      { date: '2041-09-10', supplierName: 'Mill Co', orderNumber: 'PO-0003', unitPrice: 2.7 },
      { date: '2041-09-05', supplierName: 'Salt Works', orderNumber: 'PO-0002', unitPrice: 2.2 },
      { date: '2041-09-01', supplierName: 'Mill Co', orderNumber: 'PO-0001', unitPrice: 2.5 },
    ],
  }
  const usual = { supplierItemId: 'si1', projectId, itemId: 'flour', itemCode: 'FLOUR', supplierId: 's1', supplierName: 'Mill Co',
    supplierActive: true, supplierItemCode: 'MC-12', unitPrice: 2.4, version: 0, updatedBy: 'demo-owner', updatedAt: '2041-09-01T08:00:00Z' }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    if (readsPurchaseOrders(request)) return ok(route, purchaseOrderAnswer(request.url(), [], { summary, prices }))
    if (pathname === '/api/supplier-items') return ok(route, [usual])
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Prices', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Prices', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing`)
  await page.getByLabel('Prices for').selectOption({ label: 'FLOUR' }, { timeout: 15_000 })

  // Salt Works charged less last time; Mill Co, the usual supplier, twice with 2.5 its lowest.
  const rows = page.getByRole('table', { name: 'Item prices by supplier' }).getByRole('row')
  await expect(rows.nth(1).getByRole('cell')).toHaveText(['Salt Works', '2.2', '2041-09-05 · PO-0002', '2.2', '1'])
  await expect(rows.nth(2).getByRole('cell')).toHaveText(['Mill Co (usual)', '2.7', '2041-09-10 · PO-0003', '2.5', '2'])
  await expect(rows).toHaveCount(3)
  await expect(page.getByText('Usually from Mill Co at 2.4 agreed.')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Price history' }).getByRole('listitem')).toHaveText([
    '2041-09-10 · Mill Co · PO-0003 · 2.7',
    '2041-09-05 · Salt Works · PO-0002 · 2.2',
    '2041-09-01 · Mill Co · PO-0001 · 2.5',
  ])
})
