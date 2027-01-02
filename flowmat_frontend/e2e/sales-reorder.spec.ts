import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// An earlier order written again (ADR-118): customer, items and quantities come over, the price follows today's list, past prices
// are shown, and an item that can no longer be sold is marked and stops the save. Self-made fixtures.
test('sales: an earlier order is ordered again', async ({ page }) => {
  const projectId = 'prj-again'
  const sent: unknown[] = []
  const item = (itemId: string, itemStatus: string) => ({ itemId, projectId, itemCode: itemId.toUpperCase(), itemName: itemId,
    itemType: 'finished_good', resourceCategory: null, resourceType: null, unitId: 'unit_ea', itemStatus, lotManageYn: 'N' })
  const line = (lineNo: number, itemId: string, quantity: number) => ({ lineId: `l${lineNo}`, lineNo, itemId, itemCode: itemId.toUpperCase(),
    itemName: itemId, unitCode: 'ea', quantity, unitPrice: 900, lineValue: quantity * 900, note: null, shippedQuantity: 0, workOrders: [],
    reservedQuantity: 0, reservations: [] })
  const order = { salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'cancelled', partnerId: 'bakery', partnerName: 'Bakery',
    customerReference: 'PO-7', orderDate: '2041-01-02', dueDate: '2041-01-09', note: null, orderValue: 11700, version: 2,
    cancelReason: 'typo', shipping: 'none', lines: [line(1, 'bread', 10), line(2, 'cake', 2), line(3, 'pie', 1)] }
  const past = (orderNumber: string, orderDate: string, unitPrice: number) => ({ itemId: 'bread', salesOrderId: orderNumber, orderNumber,
    orderDate, quantity: 10, unitCode: 'ea', unitPrice })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/items') return ok(route, [item('bread', 'active'), item('cake', 'discontinued')])
    if (pathname === '/api/partners') return ok(route, [{ partnerId: 'bakery', projectId, partnerName: 'Bakery', customer: true,
      supplier: false, active: true, version: 0 }])
    if (pathname === '/api/sales-prices') return ok(route, [{ priceId: 'p1', projectId, partnerId: 'bakery', itemId: 'bread',
      itemCode: 'BREAD', itemName: 'bread', unitCode: 'ea', unitPrice: 1000, note: null, version: 0 }])
    // Not one order: the shared mock would take it for an order's id.
    if (new URL(request.url()).pathname === '/api/sales-orders/past-prices') return ok(route, [past('SO-0005', '2041-02-02', 950), past('SO-0003', '2041-01-20', 900)])
    if (pathname === '/api/sales-orders' && request.method() === 'POST') {
      sent.push(request.postDataJSON())
      return ok(route, { ...order, salesOrderId: 'so-9', orderNumber: 'SO-0009', status: 'quote', version: 0, lines: [line(1, 'bread', 10)] })
    }
    if (pathname === '/api/sales-orders') return ok(route, [order])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByRole('button', { name: 'Open SO-0001' }).click()
  await page.getByRole('button', { name: 'Order again' }).click()

  const form = page.getByRole('form', { name: 'New quote' })
  await expect(form.getByText(/^From SO-0001\./)).toBeVisible()
  await expect(form.getByRole('combobox', { name: 'Customer', exact: true })).toHaveValue('bakery')
  await expect(form.getByLabel('Customer order number')).toHaveValue('')
  await expect(form.getByLabel('Due date')).toHaveValue('')
  await expect(form.getByLabel('Line 1 quantity')).toHaveValue('10')
  // Today's list price, not the earlier order's.
  await expect(form.getByLabel('Line 1 unit price')).toHaveValue('1000')
  await expect(form.getByText('This item is no longer sold.')).toBeVisible()
  await expect(form.getByText('This item was deleted.')).toBeVisible()

  await expect(form.getByText(/Last sold at 950/)).toContainText('2041-02-02')
  await form.getByText('Earlier prices').click()
  await form.getByRole('button', { name: 'Line 1: use the price of SO-0003' }).click()
  await expect(form.getByLabel('Line 1 unit price')).toHaveValue('900')

  await form.getByRole('button', { name: 'Add quote' }).click()
  await expect(form.getByText(/^Line 2: this item can no longer be sold/)).toBeVisible()
  expect(sent).toEqual([])
  await form.getByRole('button', { name: 'Remove line 3' }).click()
  await form.getByRole('button', { name: 'Remove line 2' }).click()
  await form.getByRole('button', { name: 'Add quote' }).click()
  await expect(page.getByRole('form', { name: 'SO-0009' })).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ projectId, partnerId: 'bakery', customerReference: null, dueDate: null,
    lines: [{ itemId: 'bread', quantity: 10, unitPrice: 900, note: null }] })
})
