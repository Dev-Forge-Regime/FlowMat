import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { onceAsk } from './support/ask'

/**
 * A LOT waiting for its receipt checks (docs/domain/lot-release.md) against a mocked API: the LOT detail says it is held,
 * Release LOT shows the server's refusal while a check is missing, and releases once the server allows it. A closed LOT
 * offers Reopen LOT.
 */
test('a held LOT is released after its receipt checks and a closed one is reopened', async ({ page }) => {
  const lot = (lotId: string, lotNo: string, lotStatus: string) => ({
    lotId, projectId: 'prj-e2e', itemId: 'flour', lotNo, serialNo: null, lotStatus, receivedAt: null, producedAt: null,
    expiryDate: null, productionRunId: null, quantityOnHand: 0, quantityReserved: 0, expired: false,
  })
  const lots = [lot('held', 'HELD-1', 'inspection_pending'), lot('done', 'DONE-1', 'closed')]
  let releaseCalls = 0
  const reopened: string[] = []

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'POST' && pathname === '/api/lots/held/release') {
      releaseCalls += 1
      if (releaseCalls === 1) {
        return route.fulfill({ status: 409, contentType: 'application/json',
          body: JSON.stringify({ success: false, data: null, message: 'Before releasing LOT HELD-1: record Moisture.' }) })
      }
      lots[0] = { ...lots[0], lotStatus: 'available' }
      return ok(route, { lotId: 'held', lotNo: 'HELD-1', lotStatus: 'available', checkedStandards: 1 })
    }
    if (pathname === '/api/lots/held/release-history') {
      // The release moved both held stock records (docs/domain/lot-release.md R8).
      return ok(route, { lotId: 'held', events: releaseCalls < 2 ? [] : [{ action: 'released', at: '2030-01-01T09:00:00Z',
        by: 'demo-owner', stockRows: 2 }] })
    }
    if (pathname === '/api/lots/done/release-history') {
      // The empty LOT moved no stock, yet its closing and reopening are kept (docs/domain/lot-release.md R9).
      const closed = { action: 'closed', at: '2030-01-01T08:00:00Z', by: 'demo-owner', stockRows: 0, status: 'closed' }
      return ok(route, { lotId: 'done', events: reopened.length === 0 ? [closed]
        : [{ action: 'reopened', at: '2030-01-02T08:00:00Z', by: 'demo-owner', stockRows: 0, status: 'consumed' }, closed] })
    }
    if (request.method() === 'POST' && pathname === '/api/lots/done/reopen') {
      reopened.push('done')
      lots[1] = { ...lots[1], lotStatus: 'consumed' }
      return ok(route, lots[1])
    }
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: `Unmocked ${request.method()} ${pathname}` }) })
    }
    if (pathname === '/api/lots') return ok(route, lots)
    if (pathname === '/api/items') {
      return ok(route, [{ itemId: 'flour', projectId: 'prj-e2e', itemCode: 'FLOUR', itemName: 'flour', itemType: 'material',
        resourceCategory: 'material', resourceType: null, unitId: 'unit_kg', itemStatus: 'active', lotManageYn: 'Y',
        lotReleaseRequiredYn: 'Y' }])
    }
    const trace = pathname.match(/^\/api\/lots\/([^/]+)\/trace$/)
    if (trace) {
      const found = lots.find((one) => one.lotId === trace[1]) ?? lots[0]
      return ok(route, { lot: found, direction: 'backward', nodes: [] })
    }
    return ok(route, [])
  })

  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/inventory?tab=lots')
  await page.getByRole('row', { name: /HELD-1/ }).click()
  await expect(page.getByText('held until its receipt checks pass')).toBeVisible()

  await page.getByRole('button', { name: 'Release LOT' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'record Moisture' })).toBeVisible()
  await page.getByRole('button', { name: 'Release LOT' }).click()
  await expect(page.getByRole('button', { name: 'Release LOT' })).toHaveCount(0)
  expect(releaseCalls).toBe(2)
  await expect(page.getByRole('region', { name: 'Release history' })).toContainText('Released after its receipt checks · demo-owner')
  await expect(page.getByRole('region', { name: 'Release history' })).toContainText('2 stock records')
  await expect(page.getByText('Released without checks')).toHaveCount(0)

  await page.getByRole('row', { name: /DONE-1/ }).click()
  const history = page.getByRole('region', { name: 'Release history' })
  await expect(history).toContainText('Closed · demo-owner')
  await expect(history).not.toContainText('stock record')
  await onceAsk(page, (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Reopen LOT' }).click()
  await expect.poll(() => reopened).toEqual(['done'])
  await expect(page.getByRole('button', { name: 'Reopen LOT' })).toHaveCount(0)
  await expect(history).toContainText('Reopened as consumed · demo-owner')
  await expect(history).toContainText('Closed · demo-owner')
})
