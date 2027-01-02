import { expect, test, type BrowserContext } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// One sign-in, two tabs: what one ends, the other ends, and a server that does not answer is not a sign-out.
const server = { down: false }

async function answer(context: BrowserContext) {
  server.down = false
  await context.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (server.down) return route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>' })
    if (pathname === '/api/auth/logout') return ok(route, null)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/projects') return ok(route, [{ projectId: 'prj', ownerId: 'demo-owner', projectName: 'Private Project',
      projectStatus: 'active', visibility: 'private' }])
    return ok(route, [])
  })
}

test('signing out in one tab ends what the other tab shows', async ({ page, context }) => {
  await answer(context)
  await mockedLogin(page)
  await page.goto('/projects/prj/partners')
  await expect(page.getByRole('heading', { level: 1, name: 'Partners' })).toBeVisible()
  const other = await context.newPage()
  await other.goto('/projects/prj/partners')
  await expect(other.getByRole('heading', { level: 1, name: 'Partners' })).toBeVisible()

  await other.evaluate(() => window.localStorage.removeItem('flowmat_refresh_cookie'))
  await expect(page.getByLabel('Password')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Partners' })).toHaveCount(0)
})

test('a server that does not answer leaves the address and says so, then opens the screen', async ({ page, context }) => {
  await answer(context)
  await mockedLogin(page)
  server.down = true
  await page.goto('/projects/prj/partners')
  await expect(page.getByRole('alert')).toContainText('You are not signed out')
  await expect(page.getByLabel('Password')).toHaveCount(0)
  expect(new URL(page.url()).pathname).toBe('/projects/prj/partners')
  server.down = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Partners' })).toBeVisible()
})

test('the home waits too, and each field of the sign-in form has its name', async ({ page, context }) => {
  await answer(context)
  await mockedLogin(page)
  server.down = true
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('You are not signed out')
  server.down = false
  await page.evaluate(() => window.localStorage.removeItem('flowmat_refresh_cookie'))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByLabel('User ID or email')).toBeVisible()
  await expect(page.getByLabel('Password')).toBeVisible()
  await page.getByRole('button', { name: 'Sign Up' }).first().click()
  for (const name of ['Name', 'Nickname', 'Email', 'Verification Code', 'Phone', 'Birth (optional)', 'User ID', 'Password']) {
    await expect(page.getByLabel(name, { exact: false }).first()).toBeVisible()
  }
})
