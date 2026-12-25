import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * A list and its form (shared/ui/stackedForm.ts). On a phone the form stands below the list: choosing a row goes to it and
 * the way back returns to the row. On a laptop they stand side by side and nothing moves.
 */
const orders = Array.from({ length: 40 }, (_, index) => ({
  salesOrderId: `so-${index + 1}`, projectId: 'prj-e2e', orderNumber: `SO-${String(index + 1).padStart(4, '0')}`,
  status: 'quote', partnerId: 'p1', partnerName: 'Hanbit Food Manufacturing and Distribution Co.', customerReference: null, orderDate: '2041-01-02', dueDate: null,
  note: null, orderValue: 1000, shipping: 'none', lines: [], version: 0, createdBy: 'demo-owner', createdAt: '2041-01-02T00:00:00Z',
}))

async function openSales(page: Page, width: number, height: number, rows = orders.length) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/sales-orders') return ok(route, orders.slice(0, rows))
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

// The number opens the order and stands in the first column, so no width needs the table pushed sideways.
for (const width of [1280, 1024, 390]) {
  test(`at ${width}px the first order opens without scrolling the table`, async ({ page }) => {
    await openSales(page, width, 844)
    const open = page.getByRole('button', { name: 'Open SO-0001' })
    await open.scrollIntoViewIfNeeded()
    await expect(open).toBeInViewport({ ratio: 1 })
    // Not covered or cut off by the column it stands in: the point at each end of it is the button.
    expect(await open.evaluate((button) => {
      const box = button.getBoundingClientRect()
      const list = button.closest('section')!
      return list.scrollLeft === 0 && [box.left + 1, box.right - 1]
        .every((x) => document.elementFromPoint(x, box.top + box.height / 2) === button)
    })).toBe(true)
  })
}

/** In the window and not under the bar that stays at its top, which toBeInViewport would let pass. */
async function expectUncovered(element: Locator) {
  await expect.poll(() => element.evaluate((node) => {
    const box = node.getBoundingClientRect()
    return [box.top + 1, box.bottom - 1].every((y) => node.contains(document.elementFromPoint(box.left + 4, y)))
  })).toBe(true)
}

const partners = Array.from({ length: 40 }, (_, index) => ({
  partnerId: `p-${index + 1}`, projectId: 'prj-e2e', partnerCode: `C-${index + 1}`, partnerName: `Partner ${index + 1}`,
  customer: true, supplier: false, businessNumber: null, representative: null, contactName: null, phone: null, email: null,
  address: null, paymentTermsDays: null, creditLimit: null, note: null, active: true, version: 0, createdBy: 'demo-owner',
  createdAt: '2041-01-02T00:00:00Z',
}))

for (const rows of [5, 40]) {
  test(`on a phone the form's heading shows below the top bar with ${rows} rows`, async ({ page }) => {
    await openSales(page, 390, 844, rows)
    await page.getByRole('button', { name: 'Open SO-0001' }).click()
    await expectUncovered(page.getByRole('heading', { name: /SO-0001 ·/ }))

    await page.route(/\/api\/partners/, (route) => ok(route, partners.slice(0, rows)))
    await page.goto('/projects/prj-e2e/partners')
    await page.getByRole('button', { name: 'Edit Partner 1', exact: true }).click()
    await expectUncovered(page.getByRole('heading', { name: 'Edit Partner 1' }))
    // The way back and the way to a new one look like buttons.
    const add = page.getByRole('region', { name: 'Partner list' }).getByRole('button', { name: 'New partner' })
    await expect(add).toHaveCSS('border-top-style', 'solid')
  })
}
