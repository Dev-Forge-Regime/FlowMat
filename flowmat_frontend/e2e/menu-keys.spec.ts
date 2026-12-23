import { expect, test, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// The menu drawer and a row's More list work from the keyboard. Mocked API only.

const item = { itemId: 'i1', projectId: 'prj-e2e', itemCode: 'RM-001', itemName: 'Flour', itemType: 'material',
  resourceCategory: 'material', unitId: 'unit_kg', itemStatus: 'active', lotManageYn: 'N' }

async function openInventory(page: Page) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/items') return ok(route, [item])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.evaluate(() => {
    history.pushState({}, '', '/projects/prj-e2e/inventory')
    dispatchEvent(new PopStateEvent('popstate'))
  })
}

test('the menu drawer keeps the keyboard inside and Escape gives it back to the opener', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 })
  await openInventory(page)
  const opener = page.getByRole('button', { name: 'Open menu' })
  await opener.click()
  const drawer = page.getByRole('dialog', { name: 'Menu' })
  await expect(drawer).toBeVisible()
  // Far more presses than the menu has controls: none of them reaches the screen behind.
  for (let press = 0; press < 30; press += 1) {
    await page.keyboard.press('Tab')
    expect(await drawer.evaluate((element) => element.contains(document.activeElement) || document.activeElement === document.body))
      .toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('a row\'s More list moves with the arrow keys and returns to its button', async ({ page }) => {
  await openInventory(page)
  const more = page.getByRole('button', { name: 'More actions for RM-001' })
  await more.focus()
  await page.keyboard.press('Enter')
  const edit = page.getByRole('button', { name: 'Edit', exact: true })
  const remove = page.getByRole('button', { name: 'Delete', exact: true })
  await expect(edit).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(remove).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(edit).toBeFocused()
  await page.keyboard.press('End')
  await expect(remove).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(remove).toBeHidden()
  await expect(more).toBeFocused()
})
