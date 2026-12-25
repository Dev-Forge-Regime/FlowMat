import { expect, test, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * A list and its form (shared/ui/stackedForm.ts). On a phone the form stands below the list: choosing a row goes to it and
 * the way back returns to the row. On a laptop they stand side by side and nothing moves.
 */
const orders = Array.from({ length: 40 }, (_, index) => ({
  salesOrderId: `so-${index + 1}`, projectId: 'prj-e2e', orderNumber: `SO-${String(index + 1).padStart(4, '0')}`,
  status: 'quote', partnerId: 'p1', partnerName: 'ACME', customerReference: null, orderDate: '2041-01-02', dueDate: null,
  note: null, orderValue: 1000, shipping: 'none', lines: [], version: 0, createdBy: 'demo-owner', createdAt: '2041-01-02T00:00:00Z',
}))

async function openSales(page: Page, width: number, height: number) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/sales-orders') return ok(route, orders)
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.setViewportSize({ width, height })
  await page.goto('/projects/prj-e2e/sales')
  await expect(page.getByRole('button', { name: 'Open SO-0001' })).toBeVisible({ timeout: 15_000 })
}

test('beside the list the form shows the order and the screen stays', async ({ page }) => {
  await openSales(page, 1366, 768)
  await page.getByRole('button', { name: 'Open SO-0001' }).click()
  await expect(page.getByRole('heading', { name: /SO-0001 ·/ })).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.getByRole('button', { name: 'Back to the list' })).toBeHidden()
})

test('below the list the screen goes to the form and back to the row', async ({ page }) => {
  await openSales(page, 390, 844)
  await page.getByRole('button', { name: 'Open SO-0001' }).click()
  const heading = page.getByRole('heading', { name: /SO-0001 ·/ })
  await expect(heading).toBeInViewport()
  await expect(heading).toBeFocused()
  await page.getByRole('button', { name: 'Back to the list' }).click()
  await expect(page.getByRole('button', { name: 'Open SO-0001' })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Open SO-0001' })).toBeFocused()

  await page.getByRole('region', { name: 'Sales order list' }).getByRole('button', { name: 'New quote' }).click()
  await expect(page.getByRole('heading', { name: 'New quote' })).toBeFocused()
})
