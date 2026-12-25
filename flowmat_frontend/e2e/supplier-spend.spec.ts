import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { EMPTY_SUMMARY, purchaseOrderAnswer, readsPurchaseOrders } from './support/purchaseOrders'

/** Spend by supplier over a period (docs/domain/purchasing.md PO41), mocked. */
test.use({ timezoneId: 'UTC' })

test('suppliers show what was ordered, received and returned in a period', async ({ page }) => {
  const projectId = 'prj-supplier-spend'
  await page.clock.setFixedTime(new Date('2041-09-28T03:00:00Z'))
  // The server adds up every order; the last 90 days leave out Salt Works, ordered in May.
  const mill = { supplierName: 'Mill Co', orders: 1, ordered: 12.5, received: 12.5, returned: 2.5, unpriced: 1 }
  const salt = { supplierName: 'Salt Works', orders: 1, ordered: 3, received: 3, returned: 0, unpriced: 0 }
  const summary = (_: number, spendDays: number) => ({ ...EMPTY_SUMMARY, anySpend: true, spend: spendDays ? [mill] : [mill, salt] })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    if (readsPurchaseOrders(request)) return ok(route, purchaseOrderAnswer(request.url(), [], { summary }))
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Spend', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Spend', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing`)
  const spend = page.getByRole('table', { name: 'Supplier spend' })
  // The last 90 days, as the screen starts.
  await expect(spend.getByRole('row')).toHaveCount(2, { timeout: 15_000 })
  await expect(spend.getByRole('row').nth(1)).toHaveText('Mill Co112.512.52.51')
  await page.getByLabel('Spend period').selectOption({ label: 'all time' })
  await expect(spend.getByRole('row').nth(2)).toHaveText('Salt Works13300')
  await page.getByLabel('Spend period').selectOption({ label: 'last 30 days' })
  await expect(spend.getByRole('row')).toHaveCount(2)
})
