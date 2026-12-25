import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** Sales orders and invoices a page at a time, searched on the server, and no screen that asks for all of them (ADR-103), mocked. */
test.use({ timezoneId: 'UTC', locale: 'en-US' })

const projectId = 'prj-sales-pages'
const number = (at: number) => String(at).padStart(4, '0')
const newestFirst = Array.from({ length: 230 }, (_, index) => 230 - index)
const audit = { createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }
// The oldest document is the only one of Salt Works.
const partner = (at: number) => at === 1 ? { partnerId: 'salt', partnerName: 'Salt Works' } : { partnerId: 'bakery', partnerName: 'Bakery' }
const orders = newestFirst.map((at) => ({ ...audit, ...partner(at), salesOrderId: `so${at}`, projectId, orderNumber: `SO-${number(at)}`,
  status: at > 225 ? 'quote' : 'confirmed', customerReference: null, orderDate: '2041-09-01', dueDate: null, note: null, orderValue: 20, version: 0,
  shipping: at > 3 ? 'full' : 'none', lines: [{ lineId: `l${at}`, lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
    quantity: 10, unitPrice: 2, lineValue: 20, note: null, shippedQuantity: at > 3 ? 10 : 0, workOrders: [], heldQuantity: 0, reservations: [] }] }))
const invoice = (prefix: string, live: string) => (at: number) => ({ ...audit, ...partner(at), invoiceId: `${prefix}${at}`, projectId,
  invoiceNumber: `${prefix}-${number(at)}`, supplierInvoiceNumber: null, status: live, taxType: 'taxable', issueDate: '2041-09-05', dueDate: '2041-10-05',
  supplyAmount: 1000, taxAmount: 100, totalAmount: 1100, paidAmount: at === 2 ? 0 : 1100, creditedAmount: 0, balance: at === 2 ? 1100 : 0, note: null, lines: [] })

test('sales orders and invoices load a page at a time and no screen asks for all of them', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2041-09-20T03:00:00Z'))
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 404 })
    const url = new URL(request.url())
    reads.push(url.pathname + url.search)
    if (pathname === '/api/sales-orders') return ok(route, orders)
    if (pathname === '/api/sales-invoices') return ok(route, newestFirst.map(invoice('INV', 'issued')))
    if (pathname === '/api/purchase-invoices') return ok(route, newestFirst.map(invoice('PIN', 'recorded')))
    if (pathname === '/api/partners') return ok(route, [{ partnerId: 'bakery', projectId, partnerName: 'Bakery', customer: true, supplier: true, active: true }])
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Pages', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Pages', ownerId: 'demo-owner' })
    if (pathname.endsWith('/time-zone')) return ok(route, { projectId, timeZone: 'UTC', version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)

  await page.goto(`/projects/${projectId}/sales`)
  const orderRows = page.getByRole('table', { name: 'Sales orders' }).getByRole('row')
  await expect(orderRows).toHaveCount(101, { timeout: 15_000 })
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(orderRows).toHaveCount(201)
  await page.getByRole('button', { name: 'Open SO-0230' }).click()
  await page.getByLabel('Search sales orders').fill('salt')
  await expect(orderRows).toHaveCount(2)
  await expect(orderRows.nth(1)).toContainText('SO-0001')
  // The open order stays open though the list no longer has it.
  await expect(page.getByRole('form', { name: 'SO-0230' })).toBeVisible()
  await page.getByLabel('Search sales orders').fill('')
  await page.getByLabel('Sales order status').selectOption('quote')
  await expect(orderRows).toHaveCount(6)

  await page.goto(`/projects/${projectId}/billing`)
  const invoiceRows = page.getByRole('table', { name: 'Invoices' }).getByRole('row')
  await expect(invoiceRows).toHaveCount(101)
  await expect(page.getByText('The newest 100 are shown; there are more.')).toBeVisible()
  await page.getByLabel('Search invoices').fill('inv-0002')
  await expect(invoiceRows).toHaveCount(2)

  await page.goto(`/projects/${projectId}/billing/payables`)
  const purchaseRows = page.getByRole('table', { name: 'Supplier invoice list' }).getByRole('row')
  await expect(purchaseRows).toHaveCount(101)
  // The one invoice left to pay is far down the list, and is still offered for a payment.
  await page.getByRole('button', { name: 'Record an invoice or payment' }).click()
  const payment = page.getByRole('form', { name: 'Record a payment to a supplier' })
  await payment.getByLabel('Supplier').selectOption('bakery')
  await expect(payment).toContainText('PIN-0002')

  await page.goto(`/projects/${projectId}/billing/receivables`)
  await page.getByRole('button', { name: 'Record a payment' }).first().click()
  const received = page.getByRole('form', { name: 'Record a payment' })
  await received.getByLabel('Customer').selectOption('bakery')
  await expect(received).toContainText('INV-0002')

  // Every document counts on the overview, not the ones on a page.
  await page.goto(`/projects/${projectId}/overview`)
  const glance = page.getByRole('region', { name: 'Today at a glance' })
  await expect(glance).toContainText('Sales this month230,000')
  await expect(glance).toContainText('Orders to ship360 left to ship')
  await expect(page.getByRole('table', { name: 'Order margins' }).getByRole('row')).toHaveCount(11)

  expect(reads.filter((one) => /^\/api\/(sales-orders|sales-invoices|purchase-invoices)\?/.test(one))).toEqual([])
})
