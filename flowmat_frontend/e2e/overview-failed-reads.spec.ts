import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** What the overview could not read is not shown as nothing (docs/architecture/adr/ADR-062-overview.md), mocked. */
test.use({ timezoneId: 'UTC', locale: 'en-US' })

const projectId = 'prj-ov-failed'

/** An ERP and MES project with nothing in it, whose reads that match fail. */
async function open(page: Page, fails: RegExp) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (fails.test(new URL(request.url()).pathname)) {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, data: null, message: 'Down' }) })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/overview`)
  return page.getByRole('region', { name: 'Today at a glance' })
}

test('a failed read shows a dash or says so, never 0', async ({ page }) => {
  const tiles = await open(page, /\/api\/(sales-|purchase-|receivables|payables|opportunities|inventories|stock-alerts|work-orders|items)/)
  // Every tile's figure: sales, purchases, both sides owed, to ship, deals, stock, work orders.
  await expect(tiles.locator('dt + dd')).toHaveText(Array.from({ length: 8 }, () => '—'), { timeout: 15_000 })
  await expect(tiles).not.toContainText('0')
  await expect(page.getByText('Could not load sales and purchases by month.')).toBeVisible()
  await expect(page.getByText('Could not load the order margins.')).toBeVisible()
  await expect(page.getByText('No confirmed orders yet.')).toHaveCount(0)
})

test('one failed sum leaves the others as they are', async ({ page }) => {
  const tiles = await open(page, /\/api\/sales-orders\/to-ship$/)
  await expect(tiles).toContainText('Orders to ship—— left to ship', { timeout: 15_000 })
  await expect(tiles).toContainText('Sales this month0')
  await expect(page.getByText('No confirmed orders yet.')).toBeVisible()
})
