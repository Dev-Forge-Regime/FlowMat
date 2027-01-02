import { expect, test, type Page } from '@playwright/test'
import { documentAnswer, mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ locale: 'ko-KR', viewport: { width: 390, height: 844 } })

// At a phone's width in Korean: a table scrolls sideways instead of widening the screen or breaking a column's name
// letter by letter, and a filter's entry does not lie under the button beside it.
async function open(page: Page, tab: string) {
  const items = [{ itemId: 'i1', projectId: 'p', itemCode: 'ST-SCREW-M8', itemName: '스테인리스 육각 볼트 M8x40',
    itemType: 'material', unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'Y' }]
  const stock = [{ inventoryId: 'v1', projectId: 'p', itemId: 'i1', location: 'RAW-창고-01', lotNo: '2026-09-A01', lotId: 'l1',
    quantity: 12000, reservedQuantity: 500, inventoryStatus: 'available', lastCheckedAt: '2041-09-01T00:00:00Z' }]
  const lots = [{ lotId: 'l1', projectId: 'p', itemId: 'i1', lotNo: '2026-09-A01', quantityOnHand: 12000, reservedQuantity: 500,
    lotStatus: 'active', expiryDate: '2042-03-01' }]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const path = mockedPath(route.request())
    if (await answerAuth(route, path)) return
    if (path === '/api/inventories') return ok(route, documentAnswer(route.request().url(), stock) ?? stock)
    if (path === '/api/items') return ok(route, items)
    if (path === '/api/lots') return ok(route, lots)
    if (path.endsWith('unread-count')) return ok(route, { unread: 0 })
    if (path.includes('search') || path.includes('ledger')) return ok(route, { items: [], nextCursor: null })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/p/inventory?tab=${tab}`)
}

/** Every column name of the table is one line high, and what does not fit is inside a box that scrolls. */
async function expectWideTable(page: Page, column: string) {
  const heading = page.getByRole('columnheader', { name: column, exact: true })
  await expect(heading).toBeVisible({ timeout: 15_000 })
  expect(await heading.evaluate((cell) => {
    const range = document.createRange()
    range.selectNodeContents(cell)
    return range.getClientRects().length
  })).toBe(1)
  expect(await heading.evaluate((cell) => cell.closest('.ui-scroll-x')!.getBoundingClientRect().right <= window.innerWidth)).toBe(true)
}

test('the count screen keeps its text and note inside the screen', async ({ page }) => {
  await open(page, 'count')
  await expectWideTable(page, '현재고')
  const note = page.getByPlaceholder('예: 월간 실사, A 선반')
  expect(await note.evaluate((input) => input.getBoundingClientRect().right <= window.innerWidth)).toBe(true)
  await expectAccessible(page)
})

test('the LOT table keeps its column names on one line', async ({ page }) => {
  await open(page, 'lots')
  await expectWideTable(page, '예약')
  await expectAccessible(page)
})

test('the ledger search does not lie under the clear button', async ({ page }) => {
  await open(page, 'movements')
  const search = page.getByPlaceholder('메모, 참조 또는 사람')
  await expect(search).toBeVisible({ timeout: 15_000 })
  const entry = (await search.boundingBox())!
  const clear = (await page.getByRole('button', { name: '지우기', exact: true }).boundingBox())!
  expect(entry.x + entry.width).toBeLessThanOrEqual(clear.x + 1)
  await expectAccessible(page)
})
