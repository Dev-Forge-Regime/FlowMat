import { expect, type Page, type Route } from '@playwright/test'
import { documentAnswer } from './documentLists'
import { purchaseOrderAnswer, readsPurchaseOrders } from './purchaseOrders'

/**
 * For specs that answer the whole API themselves, so nothing is written to a real database (BOMs, for one, are kept out of
 * the dev database). They run in CI's plain browser-e2e step, without REAL_API_E2E.
 */

/**
 * A successful answer in the backend's envelope. A spec's "everything else is an empty list" is, for a read of purchase orders,
 * what a project without any answers, which is not always a list. A list of sales orders or invoices given for what is worked out
 * from it (a page, the open ones, sums) is answered as that.
 */
export async function ok(route: Route, answer: unknown) {
  const none = Array.isArray(answer) && answer.length === 0 && readsPurchaseOrders(route.request())
  const data = none ? purchaseOrderAnswer(route.request().url(), [])
    : (Array.isArray(answer) ? documentAnswer(route.request().url(), answer) : undefined) ?? answer
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data, message: null }) })
}

/**
 * Answers the sign-in calls (CSRF, login, refresh, current user) as the backend does, and the home screen's question
 * whether this server drafts from a description (off, as on every test server; ADR-047); true when it did.
 */
export async function answerAuth(route: Route, pathname: string): Promise<boolean> {
  if (pathname === '/api/auth/csrf') {
    await route.fulfill({
      status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'XSRF-TOKEN=test-csrf; Path=/' },
      body: JSON.stringify({ success: true, data: 'test-csrf', message: null }),
    })
    return true
  }
  if (pathname === '/api/auth/login') {
    await route.fulfill({
      status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'flowmat_rt=test-refresh; HttpOnly; Path=/api/auth' },
      body: JSON.stringify({ success: true, data: {
        accessToken: 'eyJ.fake.access', refreshToken: null, deviceId: 'device-1', additionalInfoRequired: false,
      }, message: null }),
    })
    return true
  }
  if (pathname === '/api/auth/refresh') {
    await ok(route, { accessToken: 'eyJ.fake.access', refreshToken: null })
    return true
  }
  if (pathname === '/api/users/me') {
    await ok(route, { userId: 'demo-owner', userName: 'Demo Owner' })
    return true
  }
  if (pathname === '/api/users/me/permissions') {
    await ok(route, { canManageUsers: false })
    return true
  }
  if (pathname === '/api/process-drafts/availability') {
    await ok(route, { available: false })
    return true
  }
  // What was bought for a sales order (ADR-115): nothing, and nothing is short. A spec about buying answers first.
  const purchases = /^\/api\/sales-orders\/([^/]+)\/purchases$/.exec(pathname)
  if (purchases && route.request().method() === 'GET') {
    await ok(route, { salesOrderId: purchases[1], orderNumber: '', status: 'confirmed', bought: 0, items: [], purchases: [] })
    return true
  }
  // No freight or duty on any purchase (ADR-117). A spec about them answers first.
  if (pathname === '/api/purchase-costs' && route.request().method() === 'GET') {
    await ok(route, [])
    return true
  }
  // A project's edition (ADR-059): everything on, as for a project whose owner never chose. A spec about editions answers first.
  const edition = /^\/api\/projects\/([^/]+)\/edition$/.exec(pathname)
  if (edition && route.request().method() === 'GET') {
    await ok(route, { projectId: decodeURIComponent(edition[1]), erp: true, mes: true, flow: true, version: 0, updatedBy: null,
      updatedAt: null })
    return true
  }
  return false
}

/** Logs in through the login form; the mocked API answers it. */
export async function mockedLogin(page: Page) {
  await page.goto('/')
  await page.locator('input').nth(0).fill('demo-owner')
  await page.locator('input[type="password"]').fill('demo1234')
  // The submit button, in English or Korean (a test with a Korean locale logs in the same way).
  await page.getByRole('button', { name: /^(Log in|로그인하기)$/ }).click()
  await expect(page.locator('input[type="password"]')).toHaveCount(0, { timeout: 15_000 })
}
