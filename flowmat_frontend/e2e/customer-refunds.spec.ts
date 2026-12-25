import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// 고객 환불(ADR-076): 전표에 없는 돈보다 큰 금액과 이유 없는 환불은 보내기 전에 멈추고, 환불은 한 request id로 보내며, 이유를 적어 취소한다.
test('customer refunds: give back money on no invoice and cancel it', async ({ page }) => {
  const projectId = 'prj-rf'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let refunds: Record<string, unknown>[] = []
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: 30,
    creditLimit: null, note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null,
    updatedAt: null }
  const payment = () => {
    const back = refunds.filter((one) => one.status === 'issued').reduce((sum, one) => sum + Number(one.amount), 0)
    return { paymentId: 'pay-1', projectId, paymentNumber: 'RCV-0001', status: 'recorded', partnerId: 'bakery', partnerName: 'Bakery',
      receivedOn: '2041-10-20', amount: 15000, allocated: 11000, unapplied: 4000 - back, refunded: back, method: 'bank_transfer',
      reference: null, note: null, allocations: [], createdBy: 'demo-owner', createdAt: '2041-10-20T09:00:00Z', cancelledBy: null,
      cancelledAt: null, cancelReason: null }
  }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/period-closes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && ['/api/sales-invoices', '/api/receivables'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/customer-payments') return ok(route, [payment()])
    if (method === 'GET' && pathname === '/api/customer-refunds') return ok(route, refunds)
    if (method === 'POST' && pathname === '/api/customer-refunds') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      const made = { refundId: 'rf-1', refundNumber: 'RF-0001', status: 'issued', paymentId: 'pay-1', paymentNumber: 'RCV-0001',
        refundedOn: body.refundedOn, partnerName: 'Bakery', amount: body.amount, method: body.method, reason: body.reason, cancelReason: null }
      refunds = [made]
      return ok(route, made)
    }
    if (method === 'POST' && pathname === '/api/customer-refunds/rf-1/cancel') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      refunds = refunds.map((one) => ({ ...one, status: 'cancelled', cancelReason: body.reason }))
      return ok(route, refunds[0])
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/receivables`)
  const panel = page.getByRole('region', { name: 'Refunds' })
  await expect(panel).toBeVisible({ timeout: 15_000 })

  // 남은 4,000보다 큰 금액과 이유 없는 환불은 보내지 않는다.
  await panel.getByLabel('Payment to refund').selectOption('pay-1')
  await panel.getByLabel('Amount to refund').fill('4,001')
  await panel.getByLabel('Reason to refund').fill('Overpaid')
  await panel.getByRole('button', { name: 'Refund', exact: true }).click()
  await expect(panel.getByRole('alert')).toHaveText('Refund whole won, more than 0 and at most 4,000.')
  await panel.getByLabel('Amount to refund').fill('1,000')
  await panel.getByLabel('Reason to refund').fill(' ')
  await panel.getByRole('button', { name: 'Refund', exact: true }).click()
  await expect(panel.getByRole('alert')).toHaveText('Say why the money goes back.')
  expect(sent).toEqual([])

  // 1,000을 현금으로 돌려준다.
  await panel.getByLabel('Reason to refund').fill('Overpaid')
  await panel.getByLabel('Refund method').selectOption('cash')
  await panel.getByRole('button', { name: 'Refund', exact: true }).click()
  const row = panel.getByRole('table', { name: 'Refunds' }).getByRole('row', { name: /RF-0001/ })
  await expect(row).toContainText('Refunded')
  await expect(panel.getByLabel('Payment to refund').locator('option', { hasText: 'RCV-0001' })).toContainText('3,000')

  // 이유를 적어 취소한다.
  await row.getByLabel('Reason to cancel RF-0001').fill('Kept as credit')
  await row.getByRole('button', { name: 'Cancel refund' }).click()
  await expect(row).toContainText('Cancelled')

  expect(sent).toHaveLength(2)
  expect(sent[0].path).toBe('/api/customer-refunds')
  expect(sent[0].body).toMatchObject({ paymentId: 'pay-1', amount: 1000, method: 'cash', reason: 'Overpaid' })
  expect(typeof sent[0].body.requestId).toBe('string')
  expect(sent[1]).toEqual({ path: '/api/customer-refunds/rf-1/cancel', body: { reason: 'Kept as credit' } })
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
