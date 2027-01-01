import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// The overview (ADR-062): an ERP project sees this month's sales and purchases, what is owed both ways with what is late, orders
// to ship, open deals, stock at standard cost, the six-month chart with its table, and order margins at standard cost; MES is off, so work orders are
// neither shown nor asked for.
test('overview: the day at a glance for an ERP project', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2041-09-20T09:00:00Z'))
  const projectId = 'prj-ov'
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const invoice = (number: string, issueDate: string, supplyAmount: number, status = 'issued') => ({ invoiceId: number, invoiceNumber: number,
    issueDate, supplyAmount, status, totalAmount: supplyAmount, balance: 0, partnerId: 'bakery' })
  const order = { salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'confirmed', partnerId: 'bakery', partnerName: 'Bakery',
    shipping: 'partial', version: 1, lines: [{ lineId: 'l1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
      quantity: 10, unitPrice: 300, lineValue: 3000, note: null, shippedQuantity: 4 }] }
  const owed = (balance: number, late: number) => ({ partnerId: 'p', partnerName: 'P', balance, notDue: balance - late, days1To30: late,
    days31To60: 0, days61To90: 0, over90: 0, unapplied: 0, invoiced: balance, received: 0, paid: 0, openInvoices: 1, oldestOpenDueDate: null })
  const none = { count: 0, amount: 0, unpricedLines: 0, rows: [] }
  const work = { today: '2041-09-20', brokenPromises: 2, payUntil: '2041-09-27', toInvoice: none, toPay: none,
    toShip: { count: 1, amount: 1800, unpricedLines: 0, rows: [{ id: 'so-1', number: 'SO-0001', partnerName: 'Bakery', date: '2041-09-19', amount: 1800 }] },
    toCollect: { count: 21, amount: 1200, unpricedLines: 0, rows: [{ id: 'i-1', number: 'INV-0001', partnerName: 'Bakery', date: '2041-09-01', amount: 1200 }] },
    lateDeliveries: { count: 1, amount: 0, unpricedLines: 1, rows: [{ id: 'po-1', number: 'PO-0001', partnerName: 'Mill', date: '2041-09-18', amount: 0 }] } }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (pathname === `/api/projects/${projectId}/edition`) {
      return ok(route, { projectId, erp: true, mes: false, flow: false, version: 1, updatedBy: 'demo-owner', updatedAt: null })
    }
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/sales-invoices') {
      return ok(route, [invoice('INV-0003', '2041-09-05', 12000), invoice('INV-0002', '2041-09-10', 500, 'cancelled'),
        invoice('INV-0001', '2041-08-02', 8000)])
    }
    if (method === 'GET' && pathname === '/api/purchase-invoices') return ok(route, [invoice('PIN-0001', '2041-09-03', 4000, 'recorded')])
    if (method === 'GET' && pathname === '/api/receivables') return ok(route, [owed(13200, 1200)])
    if (method === 'GET' && pathname === '/api/payables') return ok(route, [owed(4400, 0)])
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [order])
    if (method === 'GET' && pathname === '/api/today-work') return ok(route, work)
    if (method === 'GET' && pathname === '/api/opportunities') {
      return ok(route, [{ opportunityId: 'o1', stage: 'proposal', expectedAmount: 500000 }, { opportunityId: 'o2', stage: 'won', expectedAmount: 9 }])
    }
    if (method === 'GET' && pathname === '/api/items') return ok(route, [{ itemId: 'bread', itemCode: 'BREAD', unitCost: 200 }])
    if (method === 'GET' && new URL(request.url()).pathname === '/api/inventories/totals') return ok(route, { records: 1, value: 1200, uncosted: 0, low: 0 })
    if (method === 'GET' && pathname === '/api/stock-alerts/reorder') {
      return ok(route, [{ itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', safetyStockQty: 10, availableQuantity: 6, shortageQuantity: 4 }])
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/overview`)
  const tiles = page.getByRole('region', { name: 'Today at a glance' })
  await expect(tiles).toContainText('Sales this month12,000', { timeout: 15_000 })
  await expect(tiles).toContainText('Purchases this month4,000')
  await expect(tiles).toContainText('Customers owe13,2001,200 past due')
  await expect(tiles).toContainText('Owed to suppliers4,4000 past due')
  await expect(tiles).toContainText('Orders to ship11,800 left to ship')
  await expect(tiles).toContainText('Open deals1500,000 expected')
  await expect(tiles).toContainText('Stock at standard cost1,2001 below safety stock')
  await expect(tiles).not.toContainText('Work orders open')

  // What has to be done today (ADR-111): only the groups with something in them, each opening its documents.
  const today = page.getByRole('region', { name: "Today's work" })
  await expect(today.locator('summary')).toHaveText(['Ship by today 1 1,800', 'Past due from customers 21 1,200', 'Late from suppliers 1 0'])
  await expect(today.getByRole('link', { name: '1 below safety stock' })).toHaveAttribute('href', `/projects/${projectId}/inventory?tab=stock`)
  await expect(today.getByRole('link', { name: '2 customers did not pay as promised' })).toBeVisible()
  await today.getByText('Past due from customers').click()
  await expect(today.getByText('The oldest 1 of 21 are shown.')).toBeVisible()
  await today.getByText('Late from suppliers').click()
  await expect(today.getByText('1 lines have no price and are not in the amount.')).toBeVisible()
  await expect(today.getByRole('link', { name: 'PO-0001' })).toHaveAttribute('href', `/projects/${projectId}/inventory?tab=purchasing&order=po-1`)

  await page.getByText('Show as a table').click()
  const months = page.getByRole('table', { name: 'Sales and purchases by month' })
  await expect(months.getByRole('row', { name: /2041-08/ })).toContainText('8,000')
  await expect(months.getByRole('row', { name: /2041-09/ })).toContainText('12,000')
  await expect(months.getByRole('row')).toHaveCount(7)
  await expect(page.getByRole('table', { name: 'Order margins' }).getByRole('row', { name: /SO-0001/ })).toContainText('3,0002,0001,000 (33%)')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
  // A document opens on its screen, found there.
  await today.getByText('Ship by today').click()
  await today.getByRole('link', { name: 'SO-0001' }).click()
  await expect(page.getByRole('searchbox').first()).toHaveValue('SO-0001')
})
