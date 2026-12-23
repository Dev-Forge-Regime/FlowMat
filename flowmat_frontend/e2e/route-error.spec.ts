import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// A screen whose file cannot be loaded says so in its own place, keeps the menu and offers a reload. Mocked API only.

test('a screen that cannot be loaded keeps the menu and offers a reload', async ({ page }) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    return ok(route, [])
  })
  let blocked = true
  // The built screen is assets/InventoryRoute-<hash>.js; the development server serves the source file.
  await page.route(/InventoryRoute(-[\w-]+\.js|\.tsx)/, (route) => (blocked ? route.abort() : route.continue()))
  await mockedLogin(page)
  await page.evaluate(() => {
    history.pushState({}, '', '/projects/prj-e2e/inventory')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { name: 'This screen could not be shown' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('alert')).toContainText('reload to get it')
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible()
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0)

  blocked = false
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(page.getByRole('heading', { name: 'Inventory', exact: true })).toBeVisible({ timeout: 15_000 })
})
