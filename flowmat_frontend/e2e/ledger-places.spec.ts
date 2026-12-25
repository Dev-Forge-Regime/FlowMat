import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** The movement ledger names places from its own answer, without asking for every stock record (ADR-103), mocked. */
test('the ledger says where each record is without reading all stock', async ({ page }) => {
  const projectId = 'prj-ledger'
  const reads: string[] = []
  const movement = (id: string, inventoryId: string) => ({ inventoryTransactionId: id, inventoryId, projectId, itemId: 'flour', transactionType: 'receipt',
    quantityDelta: 5, reservedDelta: 0, availableDelta: 5, quantityAfter: 5, reservedAfter: 0, availableAfter: 5, referenceType: null, referenceId: null,
    note: null, createdBy: 'demo-owner', createdAt: '2041-01-01T00:00:00Z', lotId: null, requestId: id })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const url = new URL(route.request().url())
    if (await answerAuth(route, url.pathname)) return
    reads.push(url.pathname)
    if (url.pathname === '/api/inventory-transactions/search') {
      return ok(route, { items: [movement('t2', 'a'), movement('t1', 'gone')], nextCursor: null, places: [{ inventoryId: 'a', location: 'Shelf 9', lotNo: 'L-1' }] })
    }
    if (url.pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Ledger', ownerId: 'demo-owner' }])
    if (url.pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Ledger', ownerId: 'demo-owner' })
    if (url.pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=movements`)
  const rows = page.getByRole('region', { name: 'Stock movements' }).locator('tbody > tr')
  await expect(rows).toHaveCount(2, { timeout: 15_000 })
  await expect(rows.first()).toContainText('Shelf 9 · LOT L-1')
  await expect(rows.last()).not.toContainText('Shelf 9')
  expect(reads).not.toContain('/api/inventories')
})
