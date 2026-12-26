import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** LOTs a page at a time, found and sorted out on the server (docs/architecture/adr/ADR-103-list-paging.md), against a mocked API. */
test('the LOT list pages, searches and filters on the server and reads no whole list', async ({ page }) => {
  const projectId = 'prj-lot-list'
  const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10)
  // Newest first; the oldest has expired with stock, the next runs out this week.
  const lots = Array.from({ length: 130 }, (_, index) => ({ lotId: `lot-${129 - index}`, projectId, itemId: 'milk',
    lotNo: `L${String(129 - index).padStart(3, '0')}`, serialNo: null, lotStatus: index % 2 ? 'closed' : 'available', receivedAt: null, producedAt: null,
    expiryDate: null as string | null, productionRunId: null, quantityOnHand: 0, quantityReserved: 0, expired: false }))
  Object.assign(lots[129], { lotStatus: 'available', expiryDate: day(-3), quantityOnHand: 4, expired: true })
  Object.assign(lots[128], { lotStatus: 'available', expiryDate: day(2), quantityOnHand: 6 })
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 400, body: 'Unexpected write' })
    const asked = new URL(request.url())
    reads.push(asked.pathname + asked.search)
    if (pathname === '/api/items') return ok(route, [{ itemId: 'milk', projectId, itemCode: 'MILK', itemName: 'Milk', itemType: 'material',
      resourceCategory: 'material', unitId: 'kg', itemStatus: 'active', lotManageYn: 'Y', unitCost: null }])
    if (asked.pathname === '/api/lots/search' && asked.searchParams.get('receipt')) {
      return ok(route, { items: [lots[5]], nextCursor: null, receiptChecks: [{ lotId: lots[5].lotId, missing: 2, failed: 1 }] })
    }
    if (pathname === '/api/lots') return ok(route, lots)
    const trace = /^\/api\/lots\/([^/]+)\/trace$/.exec(pathname)
    if (trace) return ok(route, { lot: lots.find((one) => one.lotId === trace[1]), direction: 'backward', nodes: [] })
    if (pathname.endsWith('/release-history')) return ok(route, { lotId: '', events: [] })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=lots`)
  const table = page.getByRole('table', { name: 'LOTs' })
  await expect(table.getByRole('row')).toHaveCount(101)
  await expect(table.getByRole('row').nth(1)).toContainText('L129')
  await expect(page.getByText('The newest 100 are shown; there are more.')).toBeVisible()

  // The outlook leads to a LOT that no page shown holds.
  const outlook = page.locator('details[aria-label="Expiry outlook"]')
  await expect(outlook).toContainText('1 expired with stock, 1 within 8 weeks, 0 later')
  await outlook.getByRole('button', { name: /^L000/ }).click()
  await expect(page.getByRole('heading', { name: 'L000' })).toBeVisible()
  await expect(page.getByText('4 on hand, 0 reserved')).toBeVisible()

  const filters = page.getByRole('search', { name: 'Filter LOTs' })
  await filters.getByLabel('LOT status').selectOption('closed')
  await expect(table.getByRole('row')).toHaveCount(65)
  // The file holds everything the filter finds.
  const download = page.waitForEvent('download')
  await filters.getByRole('button', { name: 'Download CSV' }).click()
  expect((await readFile(await (await download).path(), 'utf8')).trim().split('\r\n')).toHaveLength(65)
  await filters.getByRole('button', { name: 'Clear', exact: true }).click()
  await filters.getByLabel('Search LOTs').fill('l00')
  await expect(table.getByRole('row')).toHaveCount(11)
  await filters.getByLabel('Search LOTs').fill('nothing')
  await expect(page.getByText('No LOTs match the filter.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear the filter' }).click()
  await expect(table.getByRole('row')).toHaveCount(101)

  await filters.getByLabel('Receipt checks').selectOption('missing')
  await expect(table.getByRole('row')).toHaveCount(2)
  await expect(table).toContainText('2 required checks missing · 1 failed')
  expect(reads.filter((one) => /^\/api\/(lots|quality-inspections)\?/.test(one) && !/(itemId|lotId)=/.test(one))).toEqual([])
  expect(reads.filter((one) => one.startsWith('/api/inventories') && !one.includes('itemId='))).toEqual([])
})
