import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// A deal's items and probability (ADR-060 decision 8, CRM-1): lines and a probability are saved on a deal, the open deals add up to
// a forecast, and the quote written from the deal starts with its lines.
test('crm: a deal lists its items and probability, adds to the forecast, and its quote starts with its lines', async ({ page }) => {
  const projectId = 'prj-crm-lines'
  const sent: { method: string; path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: null,
    note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null }
  const items = [
    { itemId: 'bread', projectId, itemCode: 'BREAD', itemName: 'Bread', itemType: 'finished_good', resourceCategory: null,
      resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' },
    { itemId: 'cake', projectId, itemCode: 'CAKE', itemName: 'Cake', itemType: 'finished_good', resourceCategory: null,
      resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' },
  ]
  const base = { projectId, partnerId: 'bakery', partnerName: 'Bakery', ownerId: 'demo-owner', lostReason: null, note: null,
    expectedCloseOn: null, salesOrderId: null, orderNumber: null, orderStatus: null }
  let deal: Record<string, unknown> = { ...base, opportunityId: 'opp-1', opportunityNumber: 'OPP-0001', title: 'Weekly bread',
    stage: 'qualified', expectedAmount: 300000, probability: null, weightedAmount: null, lines: [], version: 0 }
  // A won deal is not in the forecast of open deals.
  const closed = { ...base, opportunityId: 'opp-0', opportunityNumber: 'OPP-0000', title: 'Old order', stage: 'won',
    expectedAmount: 900000, probability: 100, weightedAmount: 900000, lines: [], version: 3 }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    const body = () => request.postDataJSON() as Record<string, unknown>
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/crm-contacts', '/api/crm-activities',
      '/api/crm-follow-ups', '/api/sales-shipments', '/api/sales-orders', '/api/sales-prices', '/api/sales-prices/tiers', '/api/customer-item-codes', '/api/sales-order-plan-suggestions']
      .includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && pathname === '/api/items') return ok(route, items)
    if (method === 'GET' && pathname === '/api/opportunities') return ok(route, [deal, closed])
    if (method === 'GET' && pathname === '/api/opportunities/opp-1') return ok(route, deal)
    if (method === 'GET' && pathname === '/api/opportunities/opp-of-another') return ok(route, { ...deal, projectId: 'prj-other' })
    if (method === 'PUT' && pathname === '/api/opportunities/opp-1') {
      const input = body()
      sent.push({ method, path: pathname, body: input })
      deal = { ...deal, probability: 40, expectedAmount: 505001, weightedAmount: 202000, version: 1, lines: [
        { lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 200, unitPrice: 2400, lineValue: 480000 },
        { lineNo: 2, itemId: 'cake', itemCode: 'CAKE', itemName: 'Cake', unitCode: 'ea', quantity: 2.5, unitPrice: 10000.25,
          lineValue: 25000.625 }] }
      return ok(route, deal)
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/crm`)
  await expect(page.getByLabel('Forecast')).toHaveText('Forecast of open deals: 0 won · 1 with no probability', { timeout: 15_000 })
  await page.getByRole('region', { name: 'Qualified' }).getByRole('button', { name: /OPP-0001 Weekly bread/ }).click()

  const lines = page.getByRole('region', { name: 'Deal OPP-0001' }).getByRole('form', { name: 'Deal lines' })
  await lines.getByLabel('Deal line 1 item').selectOption('bread')
  await lines.getByLabel('Deal line 1 quantity').fill('200')
  await lines.getByRole('button', { name: 'Save items' }).click()
  await expect(lines.getByRole('alert')).toHaveText('Line 1: the unit price is 0 or more, with at most four decimals.')
  await lines.getByLabel('Deal line 1 unit price').fill('2,400')
  await lines.getByRole('button', { name: 'Add a line' }).click()
  await lines.getByLabel('Deal line 2 item').selectOption('cake')
  await lines.getByLabel('Deal line 2 quantity').fill('2.5')
  await lines.getByLabel('Deal line 2 unit price').fill('10000.25')
  await lines.getByLabel('Probability (%)').fill('40')
  await lines.getByRole('button', { name: 'Save items' }).click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toEqual({ method: 'PUT', path: '/api/opportunities/opp-1', body: { projectId, partnerId: 'bakery', title: 'Weekly bread',
    stage: 'qualified', expectedAmount: null, probability: 40, expectedCloseOn: null, lostReason: null, note: null, expectedVersion: 0,
    lines: [{ itemId: 'bread', quantity: 200, unitPrice: 2400 }, { itemId: 'cake', quantity: 2.5, unitPrice: 10000.25 }] } })
  await expect(page.getByLabel('Forecast')).toHaveText('Forecast of open deals: 202,000 won')
  await expect(page.getByRole('region', { name: 'Qualified' }).getByRole('heading')).toContainText('forecast 202,000')

  await page.getByRole('region', { name: 'Deal OPP-0001' }).getByRole('link', { name: 'Write a quote' }).click()
  await expect(page).toHaveURL(/\/sales\?partner=bakery&opportunity=opp-1$/)
  const quote = page.getByRole('form', { name: 'New quote' })
  await expect(quote.getByLabel('Line 1 item')).toHaveValue('bread')
  await expect(quote.getByLabel('Line 1 quantity')).toHaveValue('200')
  await expect(quote.getByLabel('Line 1 unit price')).toHaveValue('2400')
  await expect(quote.getByLabel('Line 2 item')).toHaveValue('cake')
  await expect(quote.getByLabel('Line 2 quantity')).toHaveValue('2.5')
  await expect(quote.getByLabel('Line 2 unit price')).toHaveValue('10000.25')

  // Opened by its address, the screen reads the deal: its customer and lines.
  await page.goto(`/projects/${projectId}/sales?opportunity=opp-1`)
  await expect(quote.getByRole('combobox').first()).toHaveValue('bakery')
  await expect(quote.getByLabel('Line 2 item')).toHaveValue('cake')
  await expect(quote.getByLabel('Line 2 quantity')).toHaveValue('2.5')
  await page.goto(`/projects/${projectId}/sales?partner=bakery&opportunity=opp-of-another`)
  await expect(page.getByRole('alert')).toHaveText('This deal could not be found in this project.')
  await expect(quote.getByRole('combobox').first()).toHaveValue('')
  await expect(quote.getByLabel('Line 1 item')).toHaveValue('')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
