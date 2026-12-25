import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** Screens that need one item's stock, or a sum of all of it, do not ask for every stock record and LOT (ADR-103), mocked. */
test.use({ timezoneId: 'UTC', locale: 'en-US' })

const projectId = 'prj-stock-reads'
const item = (itemId: string, itemCode: string) => ({ itemId, projectId, itemCode, itemName: itemCode, itemStatus: 'active', itemType: 'material',
  lotManageYn: 'Y', unitId: 'unit_kg', unitCost: 100 })
const stock = (inventoryId: string, itemId: string, quantity: number) => ({ inventoryId, projectId, itemId, quantity, reservedQuantity: 0,
  availableQuantity: quantity, inventoryStatus: 'available', location: `WH-${inventoryId}`, minThreshold: null, maxThreshold: null, stockLevel: 'ok', version: 0,
  lotId: `lot-${inventoryId}`, lotNo: `LOT-${inventoryId}`, lastCheckedAt: null, lastCheckedBy: null })
const lot = (inventoryId: string, itemId: string) => ({ lotId: `lot-${inventoryId}`, projectId, itemId, lotNo: `LOT-${inventoryId}`, lotStatus: 'available',
  expiryDate: null, expired: false, quantityOnHand: 1, quantityReserved: 0, receivedAt: null, producedAt: null, serialNo: null, productionRunId: null })

async function serve(page: Page, totals: object) {
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    const url = new URL(request.url())
    reads.push(url.pathname + url.search)
    if (url.pathname === '/api/inventories/totals') return ok(route, totals)
    if (pathname === '/api/inventories') return ok(route, [stock('A', 'flour', 7), stock('B', 'flour', 5), stock('C', 'sugar', 3)])
    if (pathname === '/api/lots') return ok(route, [lot('A', 'flour'), lot('B', 'flour'), lot('C', 'sugar')])
    if (pathname === '/api/items') return ok(route, [item('flour', 'FLOUR'), item('sugar', 'SUGAR')])
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Reads', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Reads', ownerId: 'demo-owner' })
    if (pathname === '/api/stock-analysis' || pathname === '/api/stock-waste') return ok(route, { days: 30, from: '2041-01-01T00:00:00Z', location: null, lines: [] })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  return reads
}

const whole = (reads: string[]) => reads.filter((one) => /^\/api\/(inventories|lots)\?/.test(one) && !one.includes('itemId='))

test('the overview asks for the sums, and gives no value when stock has no cost', async ({ page }) => {
  const reads = await serve(page, { records: 3, value: 1500.4, uncosted: 0, low: 0 })
  await page.goto(`/projects/${projectId}/overview`)
  const tiles = page.getByRole('region', { name: 'Today at a glance' })
  await expect(tiles).toContainText('Stock at standard cost1,5000 below safety stock', { timeout: 15_000 })
  expect(whole(reads)).toEqual([])

  await page.route('**/api/inventories/totals*', (route) => ok(route, { records: 3, value: 1200, uncosted: 1, low: 0 }))
  await page.reload()
  await expect(tiles).toContainText('Stock at standard cost—0 below safety stock · an item in stock has no cost')
})

test('an item asks for its own stock and LOTs', async ({ page }) => {
  const reads = await serve(page, { records: 3, value: 0, uncosted: 0, low: 0 })
  await page.goto(`/projects/${projectId}/inventory`)
  await page.getByRole('row', { name: /FLOUR/ }).getByRole('button', { name: 'Details' }).click({ timeout: 15_000 })
  const detail = page.getByLabel('Item stock')
  await expect(detail).toContainText('12', { timeout: 15_000 })
  await expect(detail).toContainText('2 records')
  await expect(page.getByText('LOT-A').first()).toBeVisible()
  await expect(page.getByText('LOT-C')).toHaveCount(0)
  expect(whole(reads)).toEqual([])
})

test('a run asks for the stock of its own items, and a correction for the item it adds', async ({ page }) => {
  const reads = await serve(page, { records: 3, value: 0, uncosted: 0, low: 0 })
  const run = { productionRunId: 'run-s', projectId, workflowId: null, workflowRevisionId: null, runNumber: 'RUN-S', runType: 'actual', runStatus: 'finished',
    targetItemId: null, plannedOutputQty: 1, actualOutputQty: 1, workOrderId: null, bomId: null, bomVersion: null }
  await page.route('**/api/production-runs/run-s*', (route) => ok(route, run))
  await page.route('**/api/production-runs/run-s/items*', (route) => ok(route, [{ productionRunItemId: 'ri', productionRunId: 'run-s', itemId: 'flour', inventoryId: 'A',
    direction: 'input', plannedQty: 2, actualQty: 2, unit: 'kg', lotId: 'lot-A', cancelled: false, deletedYn: 'N' }]))
  await page.route('**/api/production-runs/run-s/{cost,equipment-time,instruction,quality-checklist,material-usage}*', (route) => ok(route, {
    productionRunId: 'run-s', lines: [], open: false, instruction: null, checks: [], ready: true, required: 0, requiredPassed: 0, requiredMissing: 0, failed: 0,
    bomId: null, materialCost: 0, costComplete: true, outputQuantity: 1, costPerUnit: 0, costBasis: 'HISTORICAL', costBasisAt: '2041-01-01T00:00:00Z', estimated: false,
    defaultEquipmentId: null, suggestedMinutes: null, runningMinutes: 0, runningCost: 0 }))
  await page.goto(`/projects/${projectId}/runs/run-s`)
  await expect(page.getByText('WH-A · LOT LOT-A').first()).toBeVisible({ timeout: 15_000 })
  expect(reads.some((one) => one.includes('itemId=sugar'))).toBe(false)

  await page.getByRole('button', { name: 'Request correction', exact: true }).click()
  await page.getByRole('button', { name: 'Add a recording' }).click()
  const added = page.getByLabel('Added recording 1')
  await added.locator('select').first().selectOption('sugar')
  await expect(added.locator('select').last().locator('option')).toHaveText(['Select LOT', 'WH-C · LOT LOT-C (available 3)'])
  expect(whole(reads)).toEqual([])
})
