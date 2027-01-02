import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Customer price lists (ADR-072): a customer's prices are kept one per item, and a quote line for that customer starts from its
// price when the price is still empty; a price already typed is left as it is.
test('sales prices: keep a customer price and start a quote line from it', async ({ page }) => {
  const projectId = 'prj-prices'
  const sent: { method: string; path: string; body: unknown }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const items = [
    { itemId: 'bread', projectId, itemCode: 'BREAD', itemName: 'Bread', itemType: 'finished_good', resourceCategory: null,
      resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' },
    { itemId: 'cake', projectId, itemCode: 'CAKE', itemName: 'Cake', itemType: 'finished_good', resourceCategory: null,
      resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' },
  ]
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: null,
    creditLimit: null, note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z',
    updatedBy: null, updatedAt: null }
  const prices: Record<string, unknown>[] = [{ priceId: 'p1', projectId, partnerId: 'bakery', itemId: 'bread', itemCode: 'BREAD',
    itemName: 'Bread', unitCode: 'ea', unitPrice: 900, note: null, version: 0 }]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && pathname === '/api/items') return ok(route, items)
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-order-plan-suggestions') return ok(route, [])
    if (pathname === '/api/customer-item-codes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices/tiers') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices') {
      expect(url.searchParams.get('partnerId')).toBe('bakery')
      return ok(route, prices)
    }
    if (method === 'POST' && pathname === '/api/sales-prices') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ method, path: pathname, body })
      const added = { priceId: 'p2', projectId, partnerId: 'bakery', itemId: body.itemId, itemCode: 'CAKE', itemName: 'Cake',
        unitCode: 'ea', unitPrice: body.unitPrice, note: null, version: 0 }
      prices.push(added)
      return ok(route, added)
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await expect(page.getByText('No quotes yet. Write the first one.')).toBeVisible({ timeout: 15_000 })

  // The customer's prices: one kept, one added; a wrong price is stopped before it is sent.
  await page.getByText('Customer prices', { exact: true }).click()
  await page.getByLabel('Price list customer').selectOption('bakery')
  const table = page.getByRole('table', { name: 'Customer prices' })
  await expect(table.getByLabel('Price of BREAD')).toHaveValue('900')
  await page.getByLabel('New price item').selectOption('cake')
  await page.getByLabel('New price', { exact: true }).fill('12.34567')
  await page.getByRole('button', { name: 'Add price' }).click()
  await expect(page.getByText('A price is 0 or more, with at most four decimals.')).toBeVisible()
  await page.getByLabel('New price', { exact: true }).fill('1,200')
  await page.getByRole('button', { name: 'Add price' }).click()
  await expect(table.getByLabel('Price of CAKE')).toHaveValue('1,200')
  expect(sent).toEqual([{ method: 'POST', path: '/api/sales-prices',
    body: { projectId, partnerId: 'bakery', itemId: 'cake', unitPrice: 1200, note: null } }])

  // A quote for the customer starts each line from its price; a typed price stays.
  const form = page.getByRole('form', { name: 'New quote' })
  await form.getByRole('combobox', { name: 'Customer', exact: true }).selectOption('bakery')
  await form.getByLabel('Line 1 item').selectOption('bread')
  await expect(form.getByLabel('Line 1 unit price')).toHaveValue('900')
  await form.getByRole('button', { name: 'Add line' }).click()
  await form.getByLabel('Line 2 unit price').fill('1000')
  await form.getByLabel('Line 2 item').selectOption('cake')
  await expect(form.getByLabel('Line 2 unit price')).toHaveValue('1000')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
