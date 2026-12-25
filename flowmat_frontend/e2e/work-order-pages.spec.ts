import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** Work orders a page at a time, searched on the server, and no screen that asks for all of them (ADR-103), mocked. */
test.use({ timezoneId: 'UTC', locale: 'en-US' })

const projectId = 'prj-work-pages'
// Orders 230 to 1, newest first. The three oldest are open, the third oldest under way; all others are completed.
const orders = Array.from({ length: 230 }, (_, index) => 230 - index).map((at) => ({
  workOrderId: `wo${at}`, projectId, workflowId: 'wf', workOrderNumber: `WO-${String(at).padStart(4, '0')}`, workOrderTitle: at === 1 ? 'Rye' : `Bread ${at}`,
  workOrderStatus: at > 3 ? 'completed' : at === 3 ? 'in_progress' : 'approved', priority: 'normal', targetItemId: 'bread', targetQuantity: 10,
  plannedStartAt: null, plannedEndAt: at === 2 ? '2020-01-01T00:00:00Z' : null, actualStartAt: null, actualEndAt: null, instruction: null, assignedTo: null,
  approvedBy: null, approvedAt: null, producedQuantity: 0, runCount: 0, bomId: null, instructionUrl: null, equipmentId: at < 3 ? 'oven' : null }))

async function serve(page: Page, fails?: string) {
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    const url = new URL(request.url())
    reads.push(url.pathname + url.search)
    if (url.pathname === fails) {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, data: null, message: null }) })
    }
    if (pathname === '/api/work-orders') return ok(route, orders)
    if (pathname === '/api/workflows') return ok(route, [{ workflowId: 'wf', projectId, workflowName: 'Bread line', workflowStatus: 'published' }])
    if (pathname === '/api/production-runs') {
      return ok(route, [{ productionRunId: 'r1', projectId, workflowId: 'wf', workflowRevisionId: null, runNumber: 'RUN-1', runType: 'actual',
        runStatus: 'finished', targetItemId: 'bread', plannedOutputQty: 10, actualOutputQty: 10, workOrderId: 'wo9', workOrderNumber: 'WO-0009', bomId: null, bomVersion: null }])
    }
    if (pathname === '/api/items') return ok(route, [{ itemId: 'bread', projectId, itemCode: 'BREAD', itemName: 'Bread', itemStatus: 'active', itemType: 'product', unitId: 'unit_ea' }])
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Pages', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Pages', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  return reads
}

test('work orders load a page at a time and no screen asks for all of them', async ({ page }) => {
  const reads = await serve(page)
  await page.goto(`/projects/${projectId}/runs?workflowId=wf`)
  // The tab counts every order; a run names its order, though that one is completed; the picker has the open ones.
  await expect(page.getByRole('tab', { name: 'Work Orders (230)' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('WO-0009')).toBeVisible()
  await expect(page.getByLabel('Work order').locator('option')).toHaveText(['None', 'WO-0003 · Bread 3', 'WO-0002 · Bread 2', 'WO-0001 · Rye'])

  await page.getByRole('tab', { name: 'Work Orders (230)' }).click()
  const rows = page.getByRole('table').filter({ hasText: 'WO-' }).locator('tbody > tr')
  await expect(rows).toHaveCount(100)
  // Orders with equipment that can be planned are offered, though they are not on the page.
  const batch = page.getByRole('region', { name: 'Plan several orders' })
  await batch.getByText('Plan several orders').click()
  await expect(batch.getByRole('checkbox')).toHaveCount(2)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(rows).toHaveCount(200)
  await page.getByLabel('Search work orders').fill('rye')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('WO-0001')
  await page.getByLabel('Work order status').selectOption('completed')
  await expect(page.getByText('No work orders match.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear the filter' }).click()
  await expect(rows).toHaveCount(200)

  await page.goto(`/projects/${projectId}/overview`)
  await expect(page.getByRole('region', { name: 'Today at a glance' })).toContainText('Work orders open31 running · 1 late')
  for (const path of ['inventory?tab=stock', 'inventory?tab=warehouse', 'inventory?tab=equipment', 'sequence']) {
    await page.goto(`/projects/${projectId}/${path}`)
    await page.waitForLoadState('networkidle')
  }
  expect(reads.filter((one) => one.startsWith('/api/work-orders?'))).toEqual([])
})

test('open orders that could not be read are said so, not taken for none', async ({ page }) => {
  await serve(page, '/api/work-orders/open')
  await page.goto(`/projects/${projectId}/runs?view=work-orders`)
  await expect(page.getByText('Could not load the open work orders.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Show more' })).toBeVisible()
})

test('the work order list fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await serve(page)
  await page.goto(`/projects/${projectId}/runs?view=work-orders`)
  await expect(page.getByLabel('Search work orders')).toBeVisible({ timeout: 15_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
