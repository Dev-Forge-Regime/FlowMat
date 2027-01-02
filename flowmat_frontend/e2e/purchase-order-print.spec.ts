import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { purchaseOrderAnswer, readsPurchaseOrders } from './support/purchaseOrders'

/**
 * A purchase order opens as a page to print or hand to the supplier (docs/domain/purchasing.md PO16, ADR-116), mocked. The note,
 * which names the customer's order, is on it only when asked.
 */
test.use({ timezoneId: 'UTC' })

test('a purchase order opens as a page to print', async ({ page }) => {
  const projectId = 'prj-po-print'
  const order = { purchaseOrderId: 'po1', projectId, orderNumber: 'PO-0001', supplierName: 'Mill <& Co>', status: 'ordered', expectedDate: '2041-09-10',
    note: 'For SO-0001, due 2041-09-12', supplierId: 's1', deliverTo: 'Gate 2', createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', orderedBy: 'demo-owner', orderedAt: '2041-09-01T09:05:00Z',
    endedBy: null, endedAt: null, endReason: null, orderValue: 12500, valueComplete: true, receipts: [],
    lines: [{ lineId: 'l1', lineNo: 1, itemId: 'flour', itemCode: 'FLOUR', itemName: 'flour', unitCode: 'kg', lotTracked: false, quantity: 10,
      receivedQuantity: 0, remainingQuantity: 10, expectedDate: null, note: null, unitPrice: 1250, lineValue: 12500 }] }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    if (readsPurchaseOrders(request)) return ok(route, purchaseOrderAnswer(request.url(), [order]))
    if (pathname === '/api/supplier-items') {
      return ok(route, [{ supplierItemId: 'si1', projectId, itemId: 'flour', itemCode: 'FLOUR', supplierId: 's1', supplierName: 'mill <& co>',
        supplierActive: true, supplierItemCode: 'MC-77', version: 0, updatedBy: 'demo-owner', updatedAt: '2041-09-01T10:00:00Z' }])
    }
    if (pathname === '/api/partners/s1') {
      return ok(route, { partnerId: 's1', partnerName: 'Mill', businessNumber: '220-81-62517', contactName: 'Ms Lee', address: '2 River Road' })
    }
    if (pathname === `/api/billing-profiles/${projectId}`) {
      return ok(route, { projectId, companyName: 'Bakery Ltd', businessNumber: '123-45-67891', representative: 'Kim', address: '1 Mill Road',
        businessType: null, businessItem: null, email: null, version: 0, updatedBy: 'demo-owner', updatedAt: '2041-01-01' })
    }
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Print', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Print', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing`)
  await page.getByRole('table', { name: 'Purchase orders' }).getByRole('button', { name: 'PO-0001' }).click({ timeout: 15_000 })
  const detail = page.getByRole('region', { name: 'Purchase order PO-0001' })
  await detail.getByRole('link', { name: 'Print', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Purchase order PO-0001')
  await expect(page.getByLabel('To', { exact: true })).toContainText('Mill <& Co>')
  await expect(page.getByLabel('To', { exact: true })).toContainText('220-81-62517')
  await expect(page.getByLabel('From', { exact: true })).toContainText('Bakery Ltd')
  await expect(page.getByLabel('Order and delivery')).toContainText('Order date2041-09-01Delivery by2041-09-10Deliver toGate 2')
  // The supplier's own code for flour, as flour's usual supplier is this one (PO32).
  await expect(page.getByRole('row').nth(0)).toHaveText('#ItemTheir codeQuantityUnitUnit priceSupply')
  await expect(page.getByRole('row').nth(1)).toHaveText('1FLOUR · flourMC-7710kg1,25012,500')
  await expect(page.getByLabel('Purchase order amounts')).toContainText('Supply12,500Tax1,250Total13,750')
  await expect(page.getByText('SO-0001')).toHaveCount(0)
  await page.getByLabel('Print the notes').check()
  await expect(page.getByText('Note: For SO-0001, due 2041-09-12')).toBeVisible()

  await page.getByLabel('Tax').selectOption('exempt')
  await expect(page.getByLabel('Purchase order amounts')).toContainText('Supply12,500Tax0Total12,500')
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden()
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('link', { name: 'Back to the purchase order' }).click()
  await expect(detail).toBeVisible()
})
