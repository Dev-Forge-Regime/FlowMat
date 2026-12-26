import { expect, test } from '@playwright/test'
import { documentAnswer, mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ locale: 'ko-KR', viewport: { width: 1280, height: 900 } })

// A form that stands in a column has each name over its box: the boxes start at one left edge, however long the names.
for (const [tab, name] of [['equipment', '설비 추가'], ['locations', '위치 추가']]) {
  test(`the ${tab} form's boxes line up under their names`, async ({ page }) => {
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const pathname = mockedPath(route.request())
      if (await answerAuth(route, pathname)) return
      if (pathname.endsWith('unread-count')) return ok(route, { unread: 0 })
      if (pathname.includes('search')) return ok(route, { items: [], nextCursor: null })
      return ok(route, documentAnswer(route.request().url(), []) ?? [])
    })
    await mockedLogin(page)
    await page.goto(`/projects/p/inventory?tab=${tab}`)
    const form = page.locator('form').filter({ has: page.getByRole('heading', { name }) })
    await expect(form).toBeVisible({ timeout: 15_000 })
    const boxes = await form.locator('label > input:not([type="checkbox"]), label > select').evaluateAll((entries) =>
      entries.map((entry) => {
        const range = document.createRange()
        range.selectNodeContents(entry.parentElement!.firstChild!)
        return { left: Math.round(entry.getBoundingClientRect().left), under: entry.getBoundingClientRect().top >= range.getBoundingClientRect().bottom - 1 }
      }))
    expect(boxes.length).toBeGreaterThan(3)
    expect(boxes.every((box) => box.under)).toBe(true)
    // A fieldset sets its own boxes in by its border; nothing else differs.
    expect(Math.max(...boxes.map((box) => box.left)) - Math.min(...boxes.map((box) => box.left))).toBeLessThanOrEqual(12)
  })
}
