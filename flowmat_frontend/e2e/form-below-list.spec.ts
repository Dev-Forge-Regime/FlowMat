import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { purchaseOrderAnswer, readsPurchaseOrders } from './support/purchaseOrders'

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

const items = Array.from({ length: 40 }, (_, index) => ({ itemId: `i-${index + 1}`, projectId: 'prj-e2e',
  itemCode: `ITEM-${index + 1}`, itemName: `Item ${index + 1}`, itemType: 'material', resourceCategory: 'material', unitId: null,
  itemStatus: 'active', lotManageYn: 'N', unitCost: null }))
const purchases = Array.from({ length: 100 }, (_, index) => ({ purchaseOrderId: `po-${index + 1}`, projectId: 'prj-e2e',
  orderNumber: `PO-${String(index + 1).padStart(4, '0')}`, status: 'ordered', supplierName: 'Mill Co', expectedDate: null, note: null,
  createdBy: 'demo-owner', createdAt: '2041-01-02T00:00:00Z', orderedBy: null, orderedAt: null, endedBy: null, endedAt: null,
  endReason: null, lines: [], receipts: [] }))

async function openInventory(page: Page, tab: string, width: number) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (readsPurchaseOrders(request)) return ok(route, purchaseOrderAnswer(request.url(), purchases))
    if (pathname === '/api/items') return ok(route, items)
    // What an item's details read beside its own record.
    if (pathname === '/api/stock-analysis' || pathname === '/api/stock-waste') return ok(route, { lines: [] })
    if (/ledger|transactions\/search/.test(pathname)) return ok(route, { items: [], hasMore: false, nextCursor: null })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.setViewportSize({ width, height: 844 })
  await page.goto(`/projects/prj-e2e/inventory?tab=${tab}`)
}

for (const width of [1280, 390]) {
  test(`at ${width}px a purchase order chosen from a long list comes into view and leads back`, async ({ page }) => {
    await openInventory(page, 'purchasing', width)
    const number = page.getByRole('button', { name: 'PO-0001', exact: true })
    await number.click()
    const heading = page.getByRole('heading', { name: /PO-0001 · Mill Co/ })
    await expectUncovered(heading)
    await expect(heading).toBeFocused()
    await page.getByRole('region', { name: 'Purchase order PO-0001' }).getByRole('button', { name: 'Back to the list' }).click()
    await expect(number).toBeFocused()
    await expect(number).toBeInViewport()
  })
}

test('on a phone an item chosen to edit is shown in the form', async ({ page }) => {
  await openInventory(page, 'items', 390)
  await page.getByRole('button', { name: 'More actions for ITEM-1', exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expectUncovered(page.getByRole('heading', { name: 'Edit Item' }))
})

for (const width of [1280, 390]) {
  test(`at ${width}px the first details opened from the end of a long item list are on screen`, async ({ page }) => {
    await openInventory(page, 'items', width)
    const row = page.getByRole('row', { name: /ITEM-40 / })
    await row.getByRole('button', { name: 'Details' }).click()
    const heading = page.getByRole('heading', { name: 'ITEM-40 Item 40' })
    await expectUncovered(heading)
    await expect(heading).toBeFocused()
  })
}

test('a BOM opens from the keyboard and the way back returns to it', async ({ page }) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/items') return ok(route, items)
    if (pathname === '/api/boms') {
      return ok(route, [{ bomId: 'b1', projectId: 'prj-e2e', bomName: 'Bread', bomVersion: 1, targetItemId: 'i-1', bomStatus: 'draft',
        baseQuantity: 1, baseUnit: 'ea', effectiveFrom: null, effectiveTo: null, lines: [], version: 0 }])
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/prj-e2e/inventory?tab=boms')
  const open = page.getByRole('button', { name: 'Open Bread v1' })
  await open.press('Enter')
  await page.getByRole('button', { name: 'Back to the list' }).click()
  await expect(open).toBeFocused()
})
