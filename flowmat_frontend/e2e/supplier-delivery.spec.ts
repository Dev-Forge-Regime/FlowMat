import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { EMPTY_SUMMARY, purchaseOrderAnswer, readsPurchaseOrders } from './support/purchaseOrders'

/** How each supplier's orders arrived against their dates (docs/domain/purchasing.md PO24), mocked. */
test.use({ timezoneId: 'UTC' })

test('suppliers show how their orders arrived against the first and the last date', async ({ page }) => {
  const projectId = 'prj-supplier-delivery'
  await page.clock.setFixedTime(new Date('2041-09-25T03:00:00Z'))
  // The server adds up every order: one of Mill Co's came in in May, three days late but its line on time (PO44).
  const mill = { supplierName: 'Mill Co', received: 2, onTimeFirst: 1, onTimeLast: 2, lateNow: 0, linesReceived: 0, linesOnTime: 0,
    lateArrivals: 0, daysLate: 0 }
  const salt = { supplierName: 'Salt Works', received: 1, onTimeFirst: 0, onTimeLast: 0, lateNow: 1, linesReceived: 0, linesOnTime: 0,
    lateArrivals: 1, daysLate: 2 }
  const summary = (deliveryDays: number) => ({ ...EMPTY_SUMMARY, anyDelivery: true, delivery: [deliveryDays ? mill
    : { ...mill, received: 3, linesReceived: 1, linesOnTime: 1, lateArrivals: 1, daysLate: 3 }, salt] })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    if (readsPurchaseOrders(request)) return ok(route, purchaseOrderAnswer(request.url(), [], { summary }))
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Delivery', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Delivery', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'Asia/Seoul', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing`)
  const delivery = page.getByRole('table', { name: 'Supplier delivery' })
  // Received, on time (first), on time (last), lines on time, avg days late, late now.
  await expect(delivery.getByRole('row').nth(1)).toHaveText('Mill Co31 of 32 of 31 of 130', { timeout: 15_000 })
  await expect(delivery.getByRole('row').nth(2)).toHaveText('Salt Works10 of 10 of 1—21')
  // The last 90 days leave May out.
  await page.getByLabel('Delivery period').selectOption('90')
  await expect(delivery.getByRole('row').nth(1)).toHaveText('Mill Co21 of 22 of 2——0')
  await expect(delivery.getByRole('row').nth(2)).toHaveText('Salt Works10 of 10 of 1—21')
})
