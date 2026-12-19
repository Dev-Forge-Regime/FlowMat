import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ locale: 'en-US', trace: 'off' })

// The server side (other devices signed out, this one given a new token) is AuthAbuseProtectionIntegrationTest's; this checks
// that the screen sends the change, keeps this device signed in with the token it gets back, and says a wrong current
// password apart from success (docs/operations/pilot-readiness.md P-3).
test('changing the password keeps this device signed in, and a wrong current password changes nothing', async ({ page }) => {
  // Shaped like the server's tokens: the same person before and after, so the app keeps this session (authSession.ts).
  const jwt = (marker: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: 'demo-owner', marker }))
    .toString('base64url')}.signature`
  const firstToken = jwt('before-change')
  const newToken = jwt('after-change')
  const changes: { currentPassword: string; newPassword: string }[] = []
  const refreshCookies: string[] = []
  const console: string[] = []
  page.on('console', (message) => console.push(message.text()))

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (pathname === '/api/auth/password' && request.method() === 'POST') {
      const body = request.postDataJSON() as (typeof changes)[number]
      changes.push(body)
      if (body.currentPassword !== 'demo1234') {
        await route.fulfill({ status: 400, contentType: 'application/json',
          body: JSON.stringify({ success: false, data: null, message: 'Password is incorrect.' }) })
        return
      }
      await route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json', 'set-cookie': 'flowmat_rt=rotated-refresh; HttpOnly; Path=/api/auth' },
        body: JSON.stringify({ success: true, data: { accessToken: newToken, refreshToken: null, deviceId: 'device-1',
          additionalInfoRequired: false }, message: null }),
      })
      return
    }
    if (pathname === '/api/auth/refresh') refreshCookies.push(request.headers()['cookie'] ?? '')
    if (pathname === '/api/auth/login' || pathname === '/api/auth/refresh') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true,
        data: { accessToken: firstToken, refreshToken: null, deviceId: 'device-1', additionalInfoRequired: false }, message: null }) })
      return
    }
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    return ok(route, [])
  })

  await mockedLogin(page)
  await page.getByRole('link', { name: 'Change password' }).click()
  await expect(page).toHaveURL(/\/account\/password$/)
  await expect(page.getByText('Other devices and browsers are signed out')).toBeVisible()

  const current = page.getByLabel('Current password')
  await expect(current).toHaveAttribute('autocomplete', 'current-password')
  await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('autocomplete', 'new-password')

  // A wrong current password: the server refuses and the screen says so, keeping what was typed.
  await current.fill('not-my-password')
  await page.getByLabel('New password', { exact: true }).fill('a-new-secret')
  await page.getByLabel('New password again').fill('a-new-secret')
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByRole('alert')).toHaveText('The current password is wrong. Nothing was changed.')
  await expect(page.getByRole('alert')).toHaveAttribute('data-failure', 'wrong-current')
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue('a-new-secret')

  // The right one: changed, and this device is still signed in.
  await current.fill('demo1234')
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByRole('status')).toContainText('other devices need to sign in again')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(current).toHaveValue('')
  expect(changes).toEqual([
    { currentPassword: 'not-my-password', newPassword: 'a-new-secret' },
    { currentPassword: 'demo1234', newPassword: 'a-new-secret' },
  ])

  // Back home without signing in again, and a reload restores the session from the cookie the change rotated.
  await page.getByRole('link', { name: /Home/ }).click()
  await expect(page.getByRole('link', { name: 'Change password' })).toBeVisible()
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  const before = refreshCookies.length
  await page.reload()
  await expect(page.getByRole('link', { name: 'Change password' })).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  expect(refreshCookies.slice(before).some((cookie) => cookie.includes('flowmat_rt=rotated-refresh'))).toBe(true)
  expect(console.filter((line) => /a-new-secret|demo1234|not-my-password|after-change/.test(line))).toEqual([])
})
