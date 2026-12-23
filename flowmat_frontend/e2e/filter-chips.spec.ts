import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// Each condition a list is filtered by shows as a chip that takes only that condition off.

const item = (itemId: string, itemCode: string, itemName: string, itemStatus: string) => ({ itemId, projectId: 'prj-e2e', itemCode,
  itemName, itemType: 'material', resourceCategory: 'material', unitId: 'unit_kg', itemStatus, lotManageYn: 'N' })

test('a filter chip takes its own condition off and the keyboard moves on', async ({ page }) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/items') return ok(route, [item('i1', 'RM-001', 'Flour', 'active'), item('i2', 'RM-002', 'Sugar', 'inactive')])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.evaluate(() => {
    history.pushState({}, '', '/projects/prj-e2e/inventory')
    dispatchEvent(new PopStateEvent('popstate'))
  })

  const filter = page.getByRole('search', { name: 'Filter items' })
  const chips = filter.getByRole('list', { name: 'Applied filters' })
  await expect(filter).toBeVisible()
  await expect(chips).toHaveCount(0)

  await filter.getByRole('textbox', { name: 'Search items' }).fill('RM')
  await filter.getByRole('combobox', { name: 'Item status' }).selectOption('active')
  await expect(chips.getByRole('listitem')).toHaveCount(2)

  await chips.getByRole('button', { name: 'Stop filtering by Search: RM' }).click()
  await expect(filter.getByRole('textbox', { name: 'Search items' })).toHaveValue('')
  const status = chips.getByRole('button', { name: 'Stop filtering by Status:' })
  await expect(status).toBeFocused()

  await status.press('Enter')
  await expect(chips).toHaveCount(0)
  await expect(filter.getByRole('textbox', { name: 'Search items' })).toBeFocused()
  await expect(filter.getByRole('combobox', { name: 'Item status' })).toHaveValue('')
})
