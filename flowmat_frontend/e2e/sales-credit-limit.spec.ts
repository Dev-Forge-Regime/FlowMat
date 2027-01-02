import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Credit limits (ADR-071): a confirm the server refuses for the customer's limit shows what it would owe and why, and goes through
// only once someone gives a reason; the confirmed order keeps it.
test('sales credit limit: a refused confirm asks for a reason and the order keeps it', async ({ page }) => {
  const projectId = 'prj-credit'
  const sent: { path: string; body: unknown }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: null,
    creditLimit: 30000, note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z',
    updatedBy: null, updatedAt: null }
  let order: Record<string, unknown> = { salesOrderId: 'so-2', projectId, orderNumber: 'SO-0002', status: 'quote', partnerId: 'bakery',
    partnerName: 'Bakery', customerReference: null, orderDate: '2041-09-01', dueDate: null, note: null, orderValue: 20000,
    lines: [{ lineId: 'l1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 20,
      unitPrice: 1000, lineValue: 20000, note: null, shippedQuantity: 0 }],
    version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null, confirmedBy: null,
    confirmedAt: null, cancelledBy: null, cancelledAt: null, cancelReason: null, shipping: 'none', creditOverrideBy: null,
    creditOverrideAt: null, creditOverrideReason: null }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && pathname === '/api/items') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [order])
    // No customer prices here (ADR-072).
    if (pathname === '/api/customer-item-codes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices/tiers') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-order-plan-suggestions') return ok(route, [])
    // The confirmed order shows its panels; nothing is shipped, held or returned here.
    if (method === 'GET' && ['/api/sales-shipments', '/api/sales-returns'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname.endsWith('/shipping-options')) return ok(route, { salesOrderId: 'so-2', orderNumber: 'SO-0002', lines: [] })
    if (method === 'GET' && pathname.endsWith('/reservation-options')) {
      return ok(route, { salesOrderId: 'so-2', orderNumber: 'SO-0002', lines: [] })
    }
    if (method === 'GET' && pathname === '/api/sales-orders/so-2/credit') {
      return ok(route, { salesOrderId: 'so-2', partnerId: 'bakery', creditLimit: 30000, owed: 5500, openOrders: 4400, thisOrder: 22000,
        total: 31900, over: true })
    }
    if (method === 'POST' && pathname === '/api/sales-orders/so-2/confirm') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      if (!body.overCreditLimit) {
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
          message: 'SO-0002 would take Bakery to 31,900 won, over its credit limit of 30,000 won; confirm it over the limit with a reason, or wait for payment.' }) })
      }
      order = { ...order, status: 'confirmed', version: 1, confirmedBy: 'demo-owner', creditOverrideBy: 'demo-owner',
        creditOverrideAt: '2041-09-02T09:00:00Z', creditOverrideReason: body.reason }
      return ok(route, order)
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  const list = page.getByRole('table', { name: 'Sales orders' })
  await list.getByRole('button', { name: 'Open SO-0002' }).click({ timeout: 15_000 })
  const quote = page.getByRole('form', { name: 'SO-0002' })
  await quote.getByRole('button', { name: 'Confirm order' }).click()

  // Refused: the server's reason, and what the customer would owe.
  await expect(quote.getByRole('alert')).toContainText('over its credit limit of 30,000 won')
  const credit = quote.getByRole('group', { name: 'Credit limit' })
  await expect(credit).toContainText('Bakery would owe 31,900 won, over its credit limit of 30,000 won.')
  await expect(credit).toContainText('Owed and shipped 5,500 · still to ship 4,400 · this order 22,000')
  await expect(credit.getByRole('button', { name: 'Confirm over the limit' })).toBeDisabled()

  await credit.getByLabel('Reason to go over the limit').fill(' Paying on Friday ')
  await credit.getByRole('button', { name: 'Confirm over the limit' }).click()
  const confirmed = page.getByRole('form', { name: 'SO-0002' })
  await expect(confirmed.getByRole('heading')).toHaveText('SO-0002 · Confirmed')
  await expect(confirmed.getByText('Confirmed over the credit limit: Paying on Friday')).toBeVisible()
  expect(sent).toEqual([
    { path: '/api/sales-orders/so-2/confirm', body: { expectedVersion: 0 } },
    { path: '/api/sales-orders/so-2/confirm', body: { expectedVersion: 0, overCreditLimit: true, reason: 'Paying on Friday' } },
  ])
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
