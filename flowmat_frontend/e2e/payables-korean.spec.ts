import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Money paid to suppliers and money received from customers are called differently in Korean.
test('the payables screen names supplier invoices and payments in Korean, and receivables its own', async ({ page }) => {
  const projectId = 'prj-korean-money'
  const payment = { paymentId: 'pay-1', projectId, paymentNumber: 'PAY-0001', status: 'recorded', partnerId: 'p',
    partnerName: 'Partner', paidOn: '2041-09-05', receivedOn: '2041-09-05', amount: 100, allocated: 0, unapplied: 100,
    method: 'bank_transfer', reference: null, note: null, createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z',
    cancelledBy: null, cancelledAt: null, cancelReason: null, refunded: 0, credits: [], allocations: [] }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/supplier-payments' || pathname === '/api/customer-payments') return ok(route, [payment])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.evaluate(() => localStorage.setItem('flowmat.language', 'ko'))
  await page.goto(`/projects/${projectId}/billing/payables`)
  const paid = page.getByRole('table', { name: '지급 목록' })
  await expect(paid).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('heading', { name: '지급', exact: true })).toBeVisible()
  await expect(paid.getByRole('button', { name: '지급 취소' })).toBeVisible()
  await expect(page.getByText('입금')).toHaveCount(0)
  await expect(page.getByText('매출 전표를')).toHaveCount(0)

  await page.goto(`/projects/${projectId}/billing/receivables`)
  const received = page.getByRole('table', { name: '입금 목록' })
  await expect(received).toBeVisible()
  await expect(page.getByRole('heading', { name: '입금', exact: true })).toBeVisible()
  await expect(received.getByRole('button', { name: '입금 취소' })).toBeVisible()
})
