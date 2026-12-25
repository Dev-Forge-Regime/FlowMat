import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** Customer and supplier payments a page at a time, searched on the server, and no screen that asks for all of them (ADR-103), mocked. */
test.use({ timezoneId: 'UTC', locale: 'en-US' })

const projectId = 'prj-payment-pages'
// Payments 230 to 1, newest first; only the two oldest have money on no invoice.
const payments = (prefix: string, date: string) => Array.from({ length: 230 }, (_, index) => 230 - index).map((at) => ({
  paymentId: `${prefix}${at}`, projectId, paymentNumber: `${prefix}-${String(at).padStart(4, '0')}`, status: 'recorded', partnerId: 'p',
  partnerName: at === 1 ? 'Salt Works' : 'Bakery', [date]: '2041-09-05', amount: 1000, allocated: at > 2 ? 1000 : 400, unapplied: at > 2 ? 0 : 600,
  refunded: 0, method: 'cash', reference: at === 9 ? 'Kim' : null, note: null, allocations: [], creditUses: [], createdBy: 'demo-owner',
  createdAt: '2041-09-05T00:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }))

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
    if (pathname === '/api/customer-payments') return ok(route, payments('RCV', 'receivedOn'))
    if (pathname === '/api/supplier-payments') return ok(route, payments('PAY', 'paidOn'))
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Pages', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Pages', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  return reads
}

test('payments load a page at a time and those with money left are found', async ({ page }) => {
  const reads = await serve(page)
  for (const side of [
    { path: 'receivables', list: 'Payment list', search: 'Search payments', number: 'RCV', none: 'No payments match.' },
    { path: 'payables', list: 'Supplier payment list', search: 'Search supplier payments', number: 'PAY', none: 'No supplier payments match.' },
  ]) {
    await page.goto(`/projects/${projectId}/billing/${side.path}`)
    const rows = page.getByRole('table', { name: side.list }).locator('tbody > tr')
    await expect(rows).toHaveCount(100, { timeout: 15_000 })
    await page.getByRole('button', { name: 'Show more' }).click()
    await expect(rows).toHaveCount(200)
    await page.getByLabel(side.search).fill('kim')
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText(`${side.number}-0009`)
    await page.getByLabel('Only with money on no invoice').check()
    await expect(page.getByText(side.none)).toBeVisible()
    await page.getByLabel(side.search).fill('')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(1)).toContainText(`${side.number}-0001`)
    await page.setViewportSize({ width: 390, height: 800 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.setViewportSize({ width: 1280, height: 720 })
    if (side.path === 'receivables') {
      // Both can be refunded, though they are far down the list.
      await expect(page.getByLabel('Payment to refund').locator('option')).toHaveText(['Choose a payment', 'RCV-0002 · Bakery · 600', 'RCV-0001 · Salt Works · 600'])
    }
  }
  expect(reads.filter((one) => /^\/api\/(customer|supplier)-payments\?/.test(one))).toEqual([])
})

test('payments to refund that could not be read are said so, not taken for none', async ({ page }) => {
  await serve(page, '/api/customer-payments/open')
  await page.goto(`/projects/${projectId}/billing/receivables`)
  await expect(page.getByText('Could not load the payments to refund from.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('No payment has money left on no invoice.')).toHaveCount(0)
})
