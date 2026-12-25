import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Closing an order that will not ship in full (ADR-067): a reason is asked for, the order shows it closed with the reason and no
// shipping or holding panels, and reopening makes it confirmed again.
test('sales order close: give up the rest of a partly shipped order, then reopen it', async ({ page }) => {
  const projectId = 'prj-close'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let status: 'confirmed' | 'closed' = 'confirmed'
  let version = 3
  const order = () => ({ salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status, partnerId: 'bakery', partnerName: 'Bakery',
    customerReference: null, orderDate: '2041-09-01', dueDate: null, note: null, orderValue: 8000,
    lines: [{ lineId: 'ol-1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 8,
      unitPrice: 1000, lineValue: 8000, note: null, shippedQuantity: 3, workOrders: [], reservedQuantity: 0, reservations: [] }],
    version, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null, confirmedBy: 'demo-owner',
    confirmedAt: '2041-09-01T10:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null, shipping: 'partial',
    closedBy: status === 'closed' ? 'demo-owner' : null, closedAt: status === 'closed' ? '2041-09-05T10:00:00Z' : null,
    closeReason: status === 'closed' ? 'Customer stopped' : null })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/items', '/api/sales-shipments',
      '/api/partners', '/api/sales-order-plan-suggestions', '/api/plan-targets'].includes(pathname)) return ok(route, [])
    // Nothing came back here (ADR-069).
    if (method === 'GET' && pathname === '/api/sales-returns') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [order()])
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/reservation-options') {
      return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [] })
    }
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/shipping-options') {
      return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [] })
    }
    if (method === 'POST' && (pathname === '/api/sales-orders/so-1/close' || pathname === '/api/sales-orders/so-1/reopen')) {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      status = pathname.endsWith('/close') ? 'closed' : 'confirmed'
      version += 1
      return ok(route, order())
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByRole('button', { name: 'Open SO-0001' }).click({ timeout: 15_000 })
  const form = page.getByRole('form', { name: 'SO-0001' })
  await expect(form.getByRole('button', { name: 'Close order' })).toBeDisabled()
  await form.getByLabel('Reason to close').fill('Customer stopped')
  await form.getByRole('button', { name: 'Close order' }).click()

  await expect(form.getByRole('heading')).toHaveText('SO-0001 · Closed')
  await expect(form).toContainText('Closed: Customer stopped')
  await expect(page.getByRole('region', { name: 'Shipping' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Held stock' })).toHaveCount(0)
  await expect(page.getByRole('table', { name: 'Sales orders' })).toContainText('Closed · partly shipped')
  expect(sent[0]).toEqual({ path: '/api/sales-orders/so-1/close', body: { expectedVersion: 3, reason: 'Customer stopped' } })

  await form.getByRole('button', { name: 'Reopen order' }).click()
  await expect(form.getByRole('heading')).toHaveText('SO-0001 · Confirmed')
  await expect(page.getByRole('region', { name: 'Shipping' })).toBeVisible()
  expect(sent[1]).toEqual({ path: '/api/sales-orders/so-1/reopen', body: { expectedVersion: 4 } })
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
