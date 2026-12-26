import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * A new item has a unit from the start and quantities on the stock screen say theirs, against a mocked API in Korean: the
 * unit must be chosen and stays for the next item, the kind is read and written by its name, and the form's button stays
 * in sight.
 */
test('a new item needs a unit, the next one keeps it, and stock is shown in it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  const items: Array<Record<string, unknown>> = []
  const stock = { inventoryId: 'inv-1', projectId: 'prj-e2e', itemId: 'item-1', lotId: null,
    lotNo: null, quantity: 1500, reservedQuantity: 20, availableQuantity: 1480, location: null, inventoryStatus: 'available',
    minThreshold: null, maxThreshold: null, stockLevel: 'ok', version: 0 }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'POST' && pathname === '/api/items') {
      const item = { ...request.postDataJSON(), itemId: `item-${items.length + 1}`, activeYn: 'Y' }
      items.push(item)
      return ok(route, item)
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 400, body: 'Unexpected write' })
    if (pathname === '/api/projects/prj-e2e') return ok(route, { projectId: 'prj-e2e', projectName: '우유 시험', ownerId: 'demo-owner' })
    if (pathname === '/api/items') return ok(route, items)
    if (pathname === '/api/units') return ok(route, [['kg', 'Kilogram', 'mass'], ['ea', 'Each', 'count']].map(([unitCode, unitName, unitType]) =>
      ({ unitId: `unit_${unitCode}`, unitCode, unitName, unitType, baseUnitCode: null, conversionRate: 1, activeYn: 'Y' })))
    if (pathname === '/api/material-requirements') return ok(route, { orders: 0, problems: [], lines: [] })
    if (pathname === '/api/inventories/totals') return ok(route, { records: 1, value: 0, uncosted: 1, low: 0 })
    if (pathname === '/api/inventories/search') return ok(route, [stock])
    if (pathname === '/api/inventories/inv-1') return ok(route, stock)
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/inventory')

  const form = page.locator('section').filter({ has: page.getByRole('heading', { name: '품목 추가' }) })
  const field = (label: string) => form.locator('label').filter({ has: page.getByText(label, { exact: true }) })
  const add = form.getByRole('button', { name: '추가', exact: true })
  await expect(add).toBeInViewport({ ratio: 1, timeout: 15_000 })
  await field('코드 *').locator('input').fill('MILK')
  await field('이름 *').locator('input').fill('원유')
  await expect(field('종류').locator('input')).toHaveValue('일반')
  // A kind of one's own may begin with one of the names: it stays as typed, letter by letter.
  const kind = field('종류').locator('input')
  await kind.fill('')
  await kind.pressSequentially('소모품 상자')
  await expect(kind).toHaveValue('소모품 상자')
  await kind.fill('')
  await kind.pressSequentially('원자재')
  await add.click()
  // The browser points at the unit; nothing is sent without one.
  await expect(field('단위 *').locator('select')).toBeFocused()
  expect(items).toEqual([])
  await field('단위 *').locator('select').selectOption('unit_kg')
  await add.click()
  await expect(page.getByRole('cell', { name: '원유', exact: true })).toBeVisible()
  expect(items[0]).toMatchObject({ itemCode: 'MILK', itemType: 'raw_material', unitId: 'unit_kg' })
  await expect(field('코드 *').locator('input')).toHaveValue('')
  await expect(field('단위 *').locator('select')).toHaveValue('unit_kg')

  await field('코드 *').locator('input').fill('BAG')
  await field('이름 *').locator('input').fill('비닐')
  await kind.fill('')
  await kind.pressSequentially('일반 비닐')
  await add.click()
  await expect(page.getByRole('cell', { name: '비닐', exact: true })).toBeVisible()
  expect(items[1]).toMatchObject({ itemCode: 'BAG', itemType: '일반 비닐', unitId: 'unit_kg' })

  // On a phone the button stays too, and nothing reaches past the screen where it could not be scrolled to.
  await page.setViewportSize({ width: 390, height: 844 })
  await field('코드 *').locator('input').evaluate((input) => input.scrollIntoView({ block: 'center' }))
  await expect(add).toBeInViewport({ ratio: 1 })
  expect(await page.locator('main.inventory-route').evaluate((main) => main.scrollWidth - main.clientWidth)).toBeLessThanOrEqual(0)
  await page.setViewportSize({ width: 1280, height: 800 })

  await page.getByRole('tab', { name: '재고', exact: true }).click()
  const row = page.getByRole('table', { name: '재고 목록' }).getByRole('row').nth(1)
  await expect(row.getByRole('cell')).toContainText(['MILK · 원유', '-', '-', '1,500 kg', '20 kg', '1,480 kg'])
  await row.getByRole('button', { name: '이력' }).click()
  await expect(page.locator('#stock-history')).toContainText('1,480 kg')
})
