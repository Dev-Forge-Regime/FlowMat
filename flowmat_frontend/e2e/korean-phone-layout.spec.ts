import { expect, test, type Locator, type Page } from '@playwright/test'
import { documentAnswer, mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ locale: 'ko-KR', viewport: { width: 390, height: 844 } })

// At a phone's width in Korean: a word is not broken between its letters, a label stands apart from its entry, and
// nothing widens the screen.
async function open(page: Page, path: string) {
  const rules = [{ ruleId: 'r1', projectId: 'p', ruleName: '계획 수량 상한', targetType: 'project', targetId: 'p', conditionType: 'always',
    conditionExpr: null, actionType: 'validate', priority: 10, enabled: true }]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname.includes('rules')) return ok(route, rules)
    if (pathname.endsWith('unread-count')) return ok(route, { unread: 0 })
    if (pathname.includes('search')) return ok(route, { items: [], nextCursor: null })
    return ok(route, documentAnswer(route.request().url(), []) ?? [])
  })
  await mockedLogin(page)
  if (path !== '/') await page.goto(path)
}

/** How many lines an element's text stands on. */
const lines = (element: Locator) => element.evaluate((node) => {
  const range = document.createRange()
  range.selectNodeContents(node)
  return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size
})

const widens = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)

test('the home screen\'s top row wraps between its buttons, not inside them', async ({ page }) => {
  await open(page, '/')
  const logout = page.getByRole('button', { name: '로그아웃' })
  await expect(logout).toBeVisible({ timeout: 15_000 })
  expect(await lines(logout)).toBe(1)
  expect(await lines(page.getByRole('link', { name: '조직' }))).toBe(1)
  expect(await widens(page)).toBe(false)
})

test('the rules table keeps its column names on one line and scrolls by itself', async ({ page }) => {
  await open(page, '/projects/p/rules')
  for (const column of ['조건', '동작', '우선순위']) {
    const heading = page.getByRole('columnheader', { name: column, exact: true })
    await expect(heading).toBeVisible({ timeout: 15_000 })
    expect(await lines(heading)).toBe(1)
  }
  expect(await widens(page)).toBe(false)
})

test('a label stands apart from its entry', async ({ page }) => {
  await open(page, '/projects/p/inventory?tab=count-plans')
  const select = page.getByLabel('실사 계획 열기')
  await expect(select).toBeVisible({ timeout: 15_000 })
  expect(await select.evaluate((entry) => {
    const range = document.createRange()
    range.selectNodeContents(entry.parentElement!.firstChild!)
    return entry.getBoundingClientRect().left - range.getBoundingClientRect().right
  })).toBeGreaterThanOrEqual(4)
})

test('the location form\'s names stand apart from their boxes', async ({ page }) => {
  await open(page, '/projects/p/inventory?tab=locations')
  const form = page.getByRole('form', { name: '위치 추가' })
  await expect(form).toBeVisible({ timeout: 15_000 })
  for (const name of ['코드', '이름', '종류']) {
    expect(await form.locator('label', { hasText: name }).first().evaluate((label) => {
      const range = document.createRange()
      range.selectNodeContents(label.firstChild!)
      const said = range.getBoundingClientRect()
      const entry = label.querySelector('input, select')!.getBoundingClientRect()
      // Beside the box with a gap, or above it.
      return entry.left - said.right >= 4 || entry.top >= said.bottom - 1
    })).toBe(true)
  }
})
