import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// The quote document (ADR-064): opened from the quote on the sales screen, it shows the company and the customer, how long the
// quote is good for, the lines and the amounts in whole won worked out as the invoice will; the tax and the days are chosen for
// the print.
test('quote print: from the sales screen to a quote with its amounts', async ({ page }) => {
  const projectId = 'prj-quote'
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const quote = { salesOrderId: 'so-1', projectId, orderNumber: 'SO-0007', status: 'quote', partnerId: 'bakery', partnerName: 'Bakery',
    customerReference: 'PO-77', orderDate: '2041-01-31', dueDate: '2041-02-20', note: 'Chilled delivery', orderValue: 1003.25,
    version: 2, createdBy: 'demo-owner', createdAt: '2041-01-31T09:00:00Z', updatedBy: null, updatedAt: null, confirmedBy: null,
    confirmedAt: null, cancelledBy: null, cancelledAt: null, cancelReason: null, shipping: 'none',
    lines: [
      { lineId: 'l1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 3, unitPrice: 333.5,
        lineValue: 1000.5, note: null, shippedQuantity: 0 },
      { lineId: 'l2', lineNo: 2, itemId: 'jam', itemCode: 'JAM', itemName: 'Jam', unitCode: 'kg', quantity: 2.5, unitPrice: 1.3,
        lineValue: 3.25, note: 'sample', shippedQuantity: 0 }] }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [quote])
    if (method === 'GET' && pathname === '/api/sales-orders/so-1') return ok(route, quote)
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [])
    if (method === 'GET' && pathname === '/api/items') return ok(route, [])
    // No customer prices here (ADR-072).
    if (pathname === '/api/customer-item-codes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices/tiers') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-order-plan-suggestions') return ok(route, [])
    if (method === 'GET' && pathname === '/api/partners/bakery') {
      return ok(route, { partnerId: 'bakery', partnerName: 'Bakery', businessNumber: '220-81-62517', contactName: 'Ms Lee' })
    }
    if (method === 'GET' && pathname === `/api/billing-profiles/${projectId}`) {
      return ok(route, { projectId, companyName: 'Flour Mill Ltd', businessNumber: '123-45-67891', representative: 'Kim',
        address: '1 Mill Road', businessType: null, businessItem: null, email: null, version: 0, updatedBy: 'demo-owner', updatedAt: '2041-01-01' })
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByRole('button', { name: 'Open SO-0007' }).click({ timeout: 15_000 })
  await page.getByRole('link', { name: 'Print quote' }).click()

  await expect(page.getByRole('heading', { name: 'Quotation SO-0007' })).toBeVisible()
  await expect(page.getByLabel('From', { exact: true })).toContainText('Flour Mill Ltd')
  await expect(page.getByLabel('To', { exact: true })).toContainText('220-81-62517')
  await expect(page.getByLabel('To', { exact: true })).toContainText('PO-77')
  const facts = page.getByRole('definition').filter({ hasText: /^2041-/ })
  await expect(facts).toHaveText(['2041-01-31', '2041-03-02', '2041-02-20'])
  const lines = page.getByRole('table', { name: 'Quote lines' })
  await expect(lines.getByRole('row', { name: /BREAD/ })).toContainText('1,001')
  await expect(lines.getByRole('row', { name: /JAM/ })).toContainText('Jam (sample)')
  const amounts = page.getByLabel('Quote amounts')
  await expect(amounts).toContainText('Supply1,004Tax100Total1,104')

  await page.getByLabel('Tax').selectOption('exempt')
  await expect(amounts).toContainText('Supply1,004Tax0Total1,004')
  await page.getByLabel('Good for').selectOption('7')
  await expect(facts).toHaveText(['2041-01-31', '2041-02-07', '2041-02-20'])
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
