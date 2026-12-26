import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * A count of a large stock is narrowed to an item or a place first, and everything there is read; a small one is read whole as
 * before. The locations screen takes its sums from the server (docs/architecture/adr/ADR-103-list-paging.md).
 */
const projectId = 'prj-count-scope'
const item = (itemId: string) => ({ itemId, projectId, itemCode: itemId.toUpperCase(), itemName: `Material ${itemId}`, itemType: 'material',
  resourceCategory: 'material', unitId: 'kg', itemStatus: 'active', lotManageYn: 'N', unitCost: null })
const place = (code: string, parent: string | null, path: string, locationType: string) => ({ locationId: code.toLowerCase(), projectId,
  parentLocationId: parent, locationCode: code, locationName: null, locationType, active: true, note: null, path, depth: parent ? 1 : 0,
  stockRecords: 1, itemCount: 1, storageCondition: null })
const places = [place('WH', null, 'WH', 'warehouse'), place('B1', 'wh', 'WH / B1', 'bin'), place('YARD', null, 'YARD', 'warehouse')]
const inside: Record<string, string[]> = { WH: ['WH', 'B1'], B1: ['B1'], YARD: ['YARD'] }

async function mockProject(page: Page, records: number) {
  const row = (inventoryId: string, itemId: string, location: string) => ({ inventoryId, projectId, itemId, lotId: null, quantity: 10,
    reservedQuantity: 0, availableQuantity: 10, location, inventoryStatus: 'available', minThreshold: null, maxThreshold: null,
    stockLevel: 'ok', version: 1, lastCheckedAt: null, lastCheckedBy: null })
  // One salt record each in the warehouse, its bin and the yard; the rest is flour in the yard.
  const rows = [row('wh', 'salt', 'WH'), row('b1', 'salt', 'B1'), row('yard', 'salt', 'YARD'),
    ...Array.from({ length: records - 3 }, (_, index) => row(`flour-${index}`, 'flour', 'YARD'))]
  const reads: string[] = []
  const counts: { lines: unknown[] }[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const asked = new URL(request.url())
    if (request.method() === 'POST' && pathname === '/api/inventory-counts') {
      const body = request.postDataJSON() as (typeof counts)[number]
      counts.push(body)
      return ok(route, { countId: 'count', adjusted: body.lines.length, unchanged: 0, lines: [] })
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 400, body: 'Unexpected write' })
    if (asked.pathname === '/api/inventories') reads.push(asked.search)
    if (pathname === '/api/items') return ok(route, [item('salt'), item('flour')])
    if (pathname === '/api/storage-locations') return ok(route, places)
    if (pathname === '/api/storage-locations/stock') return ok(route, { unlisted: ['Dock', 'attic'], places: [
      { locationId: 'wh', records: 2, items: 1, mismatched: 0, condition: null, wanting: [] },
      { locationId: 'b1', records: 1, items: 1, mismatched: 1, condition: 'Chilled', wanting: [{ itemId: 'salt', itemCode: 'SALT', storageCondition: 'Dry' }] },
      { locationId: 'yard', records: 1, items: 1, mismatched: 0, condition: null, wanting: [] }] })
    const location = asked.searchParams.get('location')
    if (pathname === '/api/inventories') return ok(route, location ? rows.filter((one) => inside[location].includes(one.location)
      && (!asked.searchParams.get('itemId') || one.itemId === asked.searchParams.get('itemId'))) : rows)
    return ok(route, [])
  })
  await mockedLogin(page)
  return { reads, counts }
}

test('a large stock is counted an item or a place at a time, whole each time', async ({ page }) => {
  const { reads, counts } = await mockProject(page, 1_200)
  await page.goto(`/projects/${projectId}/inventory?tab=count`)
  const form = page.getByRole('form', { name: 'Stock count', exact: true })
  await expect(form).toContainText('This project has 1200 stock records. Choose an item or a place to count what is there.')
  await expect(form.getByLabel(/^Counted /)).toHaveCount(0)
  await expect(form).toContainText('Due for a count (–)')
  await expect(form.getByLabel('Load counted sheet')).toBeDisabled()
  expect(reads).toEqual([])

  await form.getByLabel('Place', { exact: true }).selectOption({ label: 'WH' })
  await expect(form.getByLabel(/^Counted /)).toHaveCount(2)
  await expect(form.getByLabel('What is counted')).toHaveText('2 shown of: WH')
  await form.getByLabel('Item', { exact: true }).selectOption('salt')
  await expect(form.getByLabel('What is counted')).toHaveText('2 shown of: SALT · Material salt · WH')
  expect(reads).toEqual([`?projectId=${projectId}&location=WH`, `?projectId=${projectId}&itemId=salt&location=WH`])

  const download = page.waitForEvent('download')
  await form.getByRole('button', { name: 'Download count sheet' }).click()
  const sheet = await readFile(await (await download).path(), 'utf8')
  expect(sheet).toContain('inventory_id,item,lot,location,scope,on_hand,counted')
  expect(sheet).toContain('b1,SALT · Material salt,,B1,SALT · Material salt · WH,10,')

  // Read back over another place: what is not here is said, and what is here without a count too.
  await form.getByLabel('Item', { exact: true }).selectOption('')
  await form.getByLabel('Load counted sheet').setInputFiles({ name: 'count.csv', mimeType: 'text/csv',
    buffer: Buffer.from('inventory_id,scope,counted\nb1,YARD and B1,8\nyard,YARD and B1,3\n') })
  await expect(form.getByRole('status', { name: 'Count sheet result' })).toHaveText('Loaded 1 count. '
    + '1 counted record is not among those here and was skipped. The sheet was made for YARD and B1. '
    + '1 record shown has no count and stays as it is. Check them, then apply.')

  // Typed counts hold the place until they are applied.
  await expect(form.getByLabel('Place', { exact: true })).toBeDisabled()
  await expect(form).toContainText('Apply or clear these counts before choosing another item or place.')
  await form.getByRole('button', { name: 'Apply count (1)' }).click()
  await expect.poll(() => counts.length).toBe(1)
  expect(counts[0].lines).toEqual([{ inventoryId: 'b1', countedQuantity: 8, expectedQuantity: 10 }])
  await expect(form.getByLabel('Place', { exact: true })).toBeEnabled()
  expect(reads.every((one) => one.includes('location=') || one.includes('itemId='))).toBe(true)
})

test('a small stock is read whole, and a place chosen after typing keeps what was typed', async ({ page }) => {
  const { reads, counts } = await mockProject(page, 5)
  await page.goto(`/projects/${projectId}/inventory?tab=count`)
  const form = page.getByRole('form', { name: 'Stock count', exact: true })
  await expect(form.getByLabel(/^Counted /)).toHaveCount(5)
  await expect(form.getByLabel('Item', { exact: true })).toHaveCount(0)
  await form.getByLabel('Counted SALT · Material salt at YARD').fill('4')
  await form.getByLabel('Place', { exact: true }).selectOption({ label: 'WH' })
  await expect(form.getByLabel(/^Counted /)).toHaveCount(2)
  await expect(form.getByLabel('What is counted')).toHaveText('2 shown of: WH')
  await form.getByLabel('Counted SALT · Material salt at B1').fill('6')
  await form.getByRole('button', { name: 'Apply count (2)' }).click()
  await expect.poll(() => counts.length).toBe(1)
  expect(counts[0].lines).toHaveLength(2)
  expect(reads[0]).toBe(`?projectId=${projectId}`)
})

test('the locations screen shows the sums the server worked out and reads no stock', async ({ page }) => {
  const { reads } = await mockProject(page, 5)
  await page.goto(`/projects/${projectId}/inventory?tab=locations`)
  const table = page.getByRole('table', { name: 'Storage locations' })
  await expect(table.getByRole('row', { name: /^WH Warehouse|^WH — Warehouse/ })).toContainText('1 record, 1 item · with places inside: 2 records, 1 item')
  await expect(table.getByRole('row', { name: /WH \/ B1/ })).toContainText('1 record needs another condition: SALT (Dry)')
  await expect(page.getByRole('status', { name: 'Storage condition mismatches' })).toContainText('1 stock record is kept')
  await expect(page.getByText('Stock records name 2 places not on the list: Dock, attic')).toBeVisible()
  expect(reads).toEqual([])
})
