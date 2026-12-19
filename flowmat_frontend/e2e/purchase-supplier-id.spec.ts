import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** A purchase order made from the supplier list points at the supplier by its id (docs/domain/purchasing.md PO20a), mocked. */
test.use({ timezoneId: 'UTC' })

test('a supplier chosen from the list goes on the draft with its id', async ({ page }) => {
  const projectId = 'prj-po-supplier-id'
  const flour = { itemId: 'flour', projectId, itemCode: 'FLOUR', itemName: 'flour', itemType: 'material', resourceCategory: 'material',
    unitId: 'unit_kg', itemStatus: 'active', lotManageYn: 'N', unitCost: null }
  const supplier = (supplierId: string, supplierName: string, active: boolean) => ({ supplierId, projectId, supplierName, contact: null,
    leadTimeDays: null, note: null, active, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null,
    updatedAt: null })
  const sent: Record<string, unknown>[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'POST' && pathname === '/api/purchase-orders') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push(body)
      return ok(route, { purchaseOrderId: 'po1', projectId, orderNumber: 'PO-0001', supplierName: 'Mill Co', supplierId: body.supplierId,
        status: 'draft', expectedDate: null, note: null, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', orderedBy: null,
        orderedAt: null, endedBy: null, endedAt: null, endReason: null, receipts: [], dateChanges: [], returns: [],
        lines: [{ lineId: 'l1', lineNo: 1, itemId: 'flour', itemCode: 'FLOUR', itemName: 'flour', unitCode: 'kg', lotTracked: false,
          quantity: 10, receivedQuantity: 0, remainingQuantity: 10, expectedDate: null, note: null }] })
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    if (pathname === '/api/suppliers') return ok(route, [supplier('mill-id', 'Mill Co', true), supplier('salt-id', 'Salt Works', true)])
    if (pathname === '/api/items') return ok(route, [flour])
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Supplier id', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Supplier id', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing`)
  const form = page.getByRole('form', { name: 'New purchase order' })
  await form.getByLabel('Supplier').fill('mill co', { timeout: 15_000 })
  await form.getByLabel('Line 1 item').selectOption('flour')
  await form.getByLabel('Line 1 quantity').fill('10')
  await form.getByRole('button', { name: 'Save as draft' }).click()
  await expect.poll(() => sent).toEqual([{ projectId, supplierName: 'mill co', supplierId: 'mill-id', expectedDate: null, note: null,
    lines: [{ itemId: 'flour', quantity: 10, expectedDate: null, note: null }] }])
})
