import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// The overview by period and partner (ROADMAP ERP-2): a period narrows sales and purchases to the invoices issued in it and asks
// for what is owed as of its last day; a partner narrows them to that customer's or supplier's rows by identifier, so two partners
// of the same name stay apart. The filter is kept in the address.
test('overview: sales, purchases and what is owed by period and partner', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2041-09-20T09:00:00Z'))
  const projectId = 'prj-ovf'
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  const asOf: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const invoice = (number: string, issueDate: string, supplyAmount: number, partnerId: string, partnerName: string, status = 'issued') => ({
    invoiceId: number, invoiceNumber: number, issueDate, supplyAmount, status, totalAmount: supplyAmount, balance: 0, partnerId, partnerName })
  const owed = (partnerId: string, partnerName: string, balance: number, late: number) => ({ partnerId, partnerName, balance,
    notDue: balance - late, days1To30: late, days31To60: 0, days61To90: 0, over90: 0, unapplied: 0, invoiced: balance, received: 0,
    paid: 0, openInvoices: 1, oldestOpenDueDate: null })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const pathname = mockedPath(request)
    if (pathname === `/api/projects/${projectId}/edition`) {
      return ok(route, { projectId, erp: true, mes: false, flow: false, version: 1, updatedBy: 'demo-owner', updatedAt: null })
    }
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/sales-orders', '/api/opportunities',
      '/api/items', '/api/inventories', '/api/stock-alerts/reorder'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/sales-invoices') {
      return ok(route, [invoice('INV-3', '2041-09-05', 12000, 'bakery-1', 'Bakery'), invoice('INV-2', '2041-08-10', 3000, 'bakery-2', 'Bakery'),
        invoice('INV-1', '2041-08-02', 8000, 'bakery-1', 'Bakery'), invoice('INV-0', '2041-07-31', 900, 'bakery-1', 'Bakery')])
    }
    if (method === 'GET' && pathname === '/api/purchase-invoices') {
      return ok(route, [invoice('PIN-1', '2041-08-03', 4000, 'mill', 'Mill', 'recorded')])
    }
    if (method === 'GET' && pathname === '/api/today-work') return ok(route, null)
    if (method === 'GET' && pathname === '/api/receivables') {
      asOf.push(url.searchParams.get('asOf') ?? '')
      return ok(route, [owed('bakery-1', 'Bakery', 13200, 1200), owed('bakery-2', 'Bakery', 500, 0)])
    }
    if (method === 'GET' && pathname === '/api/payables') return ok(route, [owed('mill', 'Mill', 4400, 400)])
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/overview`)
  const tiles = page.getByRole('region', { name: 'Today at a glance' })
  await expect(tiles).toContainText('Sales this month12,000', { timeout: 15_000 })
  await expect(tiles).toContainText('Customers owe13,7001,200 past due')

  const filters = page.getByRole('form', { name: 'Period and partner' })
  await filters.getByLabel('Period from').fill('2041-08-01')
  await filters.getByLabel('Period to').fill('2041-08-31')
  await expect(tiles).toContainText('Sales in the period11,000')
  await expect(tiles).toContainText('Purchases in the period4,000')
  await expect.poll(() => asOf).toContain('2041-08-31')

  // Typed by key, month, day and year one after another, the day is the one typed; no half-typed year is asked for.
  await filters.getByLabel('Period to').click({ position: { x: 14, y: 10 } })
  await page.keyboard.type('08302041', { delay: 40 })
  await expect(filters.getByLabel('Period to')).toHaveValue('2041-08-30')
  await expect(page).toHaveURL(/from=2041-08-01.*to=2041-08-30/)
  await page.keyboard.press('Tab')
  await expect(filters.getByLabel('Period to')).toHaveValue('2041-08-30')
  expect(asOf.filter((day) => !day.startsWith('2041-'))).toEqual([])
  await filters.getByLabel('Period to').fill('2041-08-31')

  // Two customers are both called Bakery; choosing one leaves the other's invoice and balance out.
  const partner = filters.getByLabel('Customer or supplier')
  await expect(partner.getByRole('option', { name: 'Bakery (customer)' })).toHaveCount(2)
  await partner.selectOption({ value: 'bakery-1' })
  await expect(tiles).toContainText('Sales in the period8,000')
  await expect(tiles).toContainText('Purchases in the period0')
  await expect(tiles).toContainText('Customers owe13,2001,200 past due')
  await expect(tiles).toContainText('Owed to suppliers00 past due')
  await expect(page).toHaveURL(/from=2041-08-01.*to=2041-08-31.*partner=bakery-1/)

  await page.getByText('Show as a table').click()
  const months = page.getByRole('table', { name: 'Sales and purchases by month' })
  await expect(months.getByRole('row', { name: /2041-08/ })).toContainText('8,000')
  await expect(months.getByRole('row', { name: /2041-07/ })).toContainText('900')

  await partner.selectOption({ value: 'mill' })
  await expect(tiles).toContainText('Sales in the period0')
  await expect(tiles).toContainText('Owed to suppliers4,400400 past due')

  await filters.getByLabel('Period from').fill('2041-09-10')
  await expect(filters.getByRole('alert')).toHaveText('The start of the period is after its end.')

  await filters.getByRole('button', { name: 'This month, all partners' }).click()
  await expect(tiles).toContainText('Sales this month12,000')
  await expect(page).not.toHaveURL(/partner=/)
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
