import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

/** The stock list a page at a time, narrowed on the server, with sums over all of it (ADR-103), mocked. */
test.use({ timezoneId: 'UTC', locale: 'en-US' })

const projectId = 'prj-stock-pages'
const stock = (at: number, itemId = at === 130 ? 'salt' : 'flour') => ({ inventoryId: `inv${at}`, projectId, itemId, quantity: at, reservedQuantity: 0, availableQuantity: at,
  inventoryStatus: 'available', location: `WH-${String(at).padStart(3, '0')}`, minThreshold: at === 129 ? 500 : null, maxThreshold: null, stockLevel: at === 129 ? 'low' : 'ok',
  version: 0, lotId: null, lotNo: null, lastCheckedAt: null, lastCheckedBy: null })
const item = (itemId: string, itemCode: string) => ({ itemId, projectId, itemCode, itemName: itemCode, itemStatus: 'active', itemType: 'material', lotManageYn: 'N',
  unitId: 'unit_kg', unitCost: 10 })

test('stock loads a page at a time, and what is further down is found, opened and added to', async ({ page }) => {
  const records = Array.from({ length: 130 }, (_, index) => stock(index + 1))
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'POST' && pathname === '/api/inventories') {
      records.push({ ...stock(131, 'salt'), location: 'New shelf' })
      return ok(route, records.at(-1))
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    const url = new URL(request.url())
    reads.push(url.pathname + url.search)
    if (url.pathname === '/api/inventories/totals') return ok(route, { records: records.length, value: 8515, uncosted: 2, low: 1 })
    if (pathname === '/api/inventories') return ok(route, records)
    if (pathname === '/api/stock-alerts') {
      return ok(route, [{ stockAlertId: 'al', projectId, inventoryId: 'inv129', itemId: 'flour', itemCode: 'FLOUR', itemName: 'FLOUR', location: 'WH-129', lotNo: null,
        alertType: 'low', severity: 'warning', thresholdValue: 500, actualValue: 129, unit: 'kg', message: null, resolved: false,
        triggeredAt: '2041-01-01T00:00:00Z', resolvedAt: null }])
    }
    if (pathname === '/api/material-requirements') return ok(route, { projectId, orders: 0, lines: [], problems: [] })
    if (pathname === '/api/items') return ok(route, [item('flour', 'FLOUR'), item('salt', 'SALT')])
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Pages', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Pages', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=stock`)
  const rows = page.getByRole('table', { name: 'Stock list' }).locator('tbody > tr')
  await expect(rows).toHaveCount(100, { timeout: 15_000 })
  // Oldest first, as before; the sums are over every record.
  await expect(rows.first()).toContainText('WH-001')
  await expect(page.getByText('The oldest 100 are shown; there are more.')).toBeVisible()
  await expect(page.getByText('Stock value 8,515')).toContainText('2 records not counted')
  await expect(page.getByText('1 stock record(s) are below their minimum.')).toBeVisible()

  // An alert opens a record that is not on the page.
  await page.getByRole('button', { name: 'Movements' }).last().click()
  await expect(page.locator('#stock-history')).toContainText('FLOUR')
  await expect(page.locator('#stock-history').getByLabel('Quantity')).toBeVisible()

  // A record just added is at the end, out of sight: it can be shown by its item.
  const form = page.locator('form').filter({ hasText: 'On hand *' })
  await form.getByRole('combobox').first().selectOption('salt')
  await form.getByLabel('On hand *').fill('5')
  await form.locator('button[type=submit]').click()
  await expect(page.getByText('SALT · SALT was added at the end of the list.')).toBeVisible()
  await page.getByRole('button', { name: 'Show this item' }).click()
  await expect(rows).toHaveCount(2)
  await expect(rows.last()).toContainText('New shelf')
  await page.getByRole('search', { name: 'Find stock' }).getByLabel('Item').selectOption('')
  await expect(rows).toHaveCount(100)

  await page.getByLabel('Only below the minimum').check()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('WH-129')
  await page.getByLabel('Search stock').fill('nowhere')
  await expect(page.getByText('No stock records match.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear the filter' }).click()
  await expect(rows).toHaveCount(100)
  await page.getByRole('search', { name: 'Find stock' }).getByLabel('Item').selectOption('salt')
  await expect(rows).toHaveCount(2)
  await page.getByRole('search', { name: 'Find stock' }).getByLabel('Item').selectOption('')
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(rows).toHaveCount(131)
  await expectAccessible(page)
  await page.setViewportSize({ width: 390, height: 800 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  expect(reads.filter((one) => one.startsWith('/api/inventories?') && !one.includes('itemId='))).toEqual([])
  await expectAccessible(page)
})

test('a putaway finds stock beyond the first page, and follows it when it moves', async ({ page }) => {
  const records = Array.from({ length: 130 }, (_, index) => stock(index + 1))
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'POST' && pathname === '/api/warehouse-tasks') {
      // Someone took some of it meanwhile.
      records[128] = { ...records[128], quantity: 3, availableQuantity: 3 }
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, data: null, message: 'The stock moved.' }) })
    }
    const url = new URL(request.url())
    reads.push(url.pathname + url.search)
    if (pathname === '/api/inventories') return ok(route, records)
    if (pathname === '/api/items') return ok(route, [item('flour', 'FLOUR'), item('salt', 'SALT')])
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Pages', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Pages', ownerId: 'demo-owner' })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=tasks`)
  const form = page.getByRole('form', { name: 'New putaway' })
  const options = form.getByLabel('Stock record').getByRole('option')
  await expect(options).toHaveCount(101, { timeout: 15_000 })
  await form.getByLabel('Search stock to choose').fill('wh-129')
  await expect(options).toHaveText(['Choose...', 'FLOUR · WH-129 · 129 free'])
  await form.getByLabel('Stock record').selectOption('inv129')
  // It stays chosen while something else is searched for.
  await form.getByLabel('Search stock to choose').fill('nowhere')
  await expect(form.getByText('No stock to choose from matches.')).toBeVisible()
  await expect(form.getByLabel('Stock record')).toHaveValue('inv129')
  await form.getByLabel('Quantity', { exact: true }).fill('5')
  await form.getByLabel('To', { exact: true }).fill('Shelf')
  await form.getByRole('button', { name: 'Plan putaway' }).click()
  await expect(form.getByRole('alert')).toContainText('The stock moved.')
  expect(reads.filter((one) => one.startsWith('/api/inventories?'))).toEqual([])
})
