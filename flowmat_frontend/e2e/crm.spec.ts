import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// CRM-lite (ADR-060): a deal is added for a customer, a call with a next step is logged on it, and its quote is written on the sales
// screen with the customer chosen and linked back to the deal.
test('crm: a deal, an activity with a next step, and the quote it leads to', async ({ page }) => {
  const projectId = 'prj-crm'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: null,
    note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null }
  const items = [{ itemId: 'bread', projectId, itemCode: 'BREAD', itemName: 'Bread', itemType: 'finished_good', resourceCategory: null,
    resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' }]
  let deal: Record<string, unknown> | null = null
  const activities: Record<string, unknown>[] = []
  const orders: Record<string, unknown>[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    const body = () => request.postDataJSON() as Record<string, unknown>
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/crm-contacts',
      '/api/sales-shipments'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && pathname === '/api/items') return ok(route, items)
    if (method === 'GET' && pathname === '/api/opportunities') return ok(route, deal ? [deal] : [])
    if (method === 'GET' && pathname === '/api/crm-activities') return ok(route, activities)
    if (method === 'GET' && pathname === '/api/crm-follow-ups') return ok(route, activities.filter((one) => one.nextStep))
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, orders)
    // The sales screen asks what is left to plan (ADR-065); nothing here.
    // No customer prices here (ADR-072).
    if (method === 'GET' && pathname === '/api/sales-prices') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices/tiers') return ok(route, [])
    if (method === 'GET' && pathname === '/api/customer-item-codes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-order-plan-suggestions') return ok(route, [])
    if (method === 'POST' && pathname === '/api/opportunities') {
      sent.push({ path: pathname, body: body() })
      deal = { ...body(), opportunityId: 'opp-1', projectId, opportunityNumber: 'OPP-0001', partnerName: 'Bakery', stage: 'lead',
        ownerId: 'demo-owner', lostReason: null, note: null, salesOrderId: null, orderNumber: null, orderStatus: null, weightedAmount: null,
        lines: [], version: 0 }
      return ok(route, deal)
    }
    if (method === 'POST' && pathname === '/api/crm-activities') {
      sent.push({ path: pathname, body: body() })
      activities.unshift({ activityId: 'act-1', projectId, partnerName: 'Bakery', contactName: null, opportunityNumber: 'OPP-0001',
        nextStepDone: false, createdBy: 'demo-owner', createdAt: '2041-09-02T09:00:00Z', ...body() })
      return ok(route, activities[0])
    }
    if (method === 'POST' && pathname === '/api/sales-orders') {
      const input = body()
      sent.push({ path: pathname, body: input })
      orders.unshift({ salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'quote', partnerName: 'Bakery', version: 0,
        createdBy: 'demo-owner', createdAt: '2041-09-02T09:00:00Z', confirmedBy: null, confirmedAt: null, cancelledBy: null,
        cancelledAt: null, cancelReason: null, ...input, orderValue: 480000, lines: [{ lineId: 'l1', lineNo: 1, itemId: 'bread',
          itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 200, unitPrice: 2400, lineValue: 480000, note: null }] })
      return ok(route, orders[0])
    }
    if (method === 'POST' && pathname === '/api/opportunities/opp-1/quote') {
      sent.push({ path: pathname, body: body() })
      deal = { ...deal, salesOrderId: 'so-1', orderNumber: 'SO-0001', orderStatus: 'quote', stage: 'proposal', version: 1 }
      return ok(route, deal)
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/crm`)
  const newDeal = page.getByRole('form', { name: 'New deal' })
  await newDeal.getByRole('combobox', { name: 'Customer', exact: true }).selectOption('bakery', { timeout: 15_000 })
  await newDeal.getByLabel('Title').fill('Weekly bread')
  await newDeal.getByLabel('Expected amount (won)').fill('500,000')
  await newDeal.getByRole('button', { name: 'Add deal' }).click()
  expect(sent[0]).toEqual({ path: '/api/opportunities', body: { projectId, partnerId: 'bakery', title: 'Weekly bread', stage: null,
    expectedAmount: 500000, probability: null, expectedCloseOn: null, lostReason: null, note: null } })
  await expect(page.getByRole('region', { name: 'Lead' }).getByRole('button', { name: /OPP-0001 Weekly bread/ })).toBeVisible()

  const panel = page.getByRole('region', { name: 'Deal OPP-0001' })
  const log = panel.getByRole('form', { name: 'Log an activity' })
  await log.getByLabel('Date').fill('2041-09-02')
  await log.getByLabel('What happened').fill('Asked for a price for 200 loaves a week')
  await log.getByLabel('Next step').fill('Send the quote')
  await log.getByLabel('By').fill('2041-09-04')
  await log.getByRole('button', { name: 'Log activity' }).click()
  expect(sent[1]).toEqual({ path: '/api/crm-activities', body: { projectId, partnerId: 'bakery', contactId: null, opportunityId: 'opp-1',
    kind: 'call', happenedOn: '2041-09-02', summary: 'Asked for a price for 200 loaves a week', nextStep: 'Send the quote',
    nextStepOn: '2041-09-04' } })
  await expect(page.getByRole('region', { name: 'Next steps' })).toContainText('Send the quote')
  await expect(panel.getByRole('list', { name: 'Activities' })).toContainText('Asked for a price')

  await panel.getByRole('link', { name: 'Write a quote' }).click()
  await expect(page).toHaveURL(/\/sales\?partner=bakery&opportunity=opp-1$/)
  const quote = page.getByRole('form', { name: 'New quote' })
  await expect(quote.getByRole('combobox', { name: 'Customer', exact: true })).toHaveValue('bakery')
  await quote.getByLabel('Line 1 item').selectOption('bread')
  await quote.getByLabel('Line 1 quantity').fill('200')
  await quote.getByLabel('Line 1 unit price').fill('2400')
  await quote.getByRole('button', { name: 'Add quote' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'The quote is linked to OPP-0001.' })).toBeVisible()
  expect(sent.at(-1)).toEqual({ path: '/api/opportunities/opp-1/quote', body: { salesOrderId: 'so-1' } })
  await expect(page).toHaveURL(/\/sales$/)

  await page.getByRole('link', { name: 'Back to the deals' }).click()
  await page.getByRole('region', { name: 'Proposal' }).getByRole('button', { name: /OPP-0001/ }).click()
  await expect(page.getByRole('region', { name: 'Deal OPP-0001' }).getByRole('note')).toHaveText('Quote SO-0001 · Quote')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
