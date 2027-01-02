import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Due dates by line (ADR-120): a quote takes a day for a line, the list shows the next one, and a confirmed order's dates move with a
// reason that is kept. Self-made fixtures.
test('sales: lines are due on their own days and a confirmed date moves with a reason', async ({ page }) => {
  const projectId = 'prj-due'
  const sent: unknown[] = []
  const moved: unknown[] = []
  const item = (itemId: string) => ({ itemId, projectId, itemCode: itemId.toUpperCase(), itemName: itemId, itemType: 'finished_good',
    resourceCategory: null, resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' })
  const line = (lineNo: number, itemId: string, dueDate: string | null) => ({ lineId: `l${lineNo}`, lineNo, itemId, itemCode: itemId.toUpperCase(),
    itemName: itemId, unitCode: 'ea', quantity: 2, unitPrice: 1000, lineValue: 2000, note: null, shippedQuantity: 0, workOrders: [],
    reservedQuantity: 0, reservations: [], dueDate })
  let order: Record<string, unknown> = { salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'confirmed', partnerId: 'bakery',
    partnerName: 'Bakery', customerReference: null, orderDate: '2041-03-01', dueDate: '2041-03-20', note: null, orderValue: 4000, version: 1,
    shipping: 'none', lines: [line(1, 'bread', '2041-03-05'), line(2, 'cake', null)], dateChanges: [] }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/items') return ok(route, [item('bread'), item('cake')])
    if (pathname === '/api/partners') return ok(route, [{ partnerId: 'bakery', projectId, partnerName: 'Bakery', customer: true,
      supplier: false, active: true, version: 0 }])
    if (/\/(reservation|shipping)-options$/.test(pathname)) return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [] })
    if (pathname === '/api/sales-orders/so-1/due-dates') {
      moved.push(request.postDataJSON())
      order = { ...order, version: 2, lines: [line(1, 'bread', '2041-03-05'), line(2, 'cake', '2041-03-25')], dateChanges: [{ changeId: 'c1',
        lineId: 'l2', lineNo: 2, previousDate: null, dueDate: '2041-03-25', reason: 'oven', changedBy: 'demo-owner', changedAt: '2041-03-02T09:00:00Z' }] }
      return ok(route, order)
    }
    if (pathname === '/api/sales-orders' && request.method() === 'POST') {
      sent.push(request.postDataJSON())
      return ok(route, { ...order, salesOrderId: 'so-2', orderNumber: 'SO-0002', status: 'quote' })
    }
    if (pathname === '/api/sales-orders') return ok(route, [order])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)

  // A quote: the day is asked for only when wanted, and sent for that line alone.
  const quote = page.getByRole('form', { name: 'New quote' })
  await quote.getByRole('combobox', { name: 'Customer', exact: true }).selectOption('bakery')
  await quote.getByLabel('Order date').fill('2041-03-01')
  await expect(quote.getByLabel('Line 1 due date')).toHaveCount(0)
  await quote.getByLabel('Lines are due on different days').check()
  await quote.getByLabel('Line 1 item').selectOption('bread')
  await quote.getByLabel('Line 1 quantity').fill('2')
  await quote.getByLabel('Line 1 unit price').fill('1000')
  await quote.getByLabel('Line 1 due date').fill('2041-02-01')
  await quote.getByRole('button', { name: 'Add quote' }).click()
  await expect(quote.getByText('Line 1: the due date cannot be before the order date.')).toBeVisible()
  await quote.getByLabel('Line 1 due date').fill('2041-03-05')
  await quote.getByRole('button', { name: 'Add line', exact: true }).click()
  await quote.getByLabel('Line 2 item').selectOption('cake')
  await quote.getByLabel('Line 2 quantity').fill('1')
  await quote.getByLabel('Line 2 unit price').fill('1')
  await quote.getByRole('button', { name: 'Add quote' }).click()
  await expect(page.getByRole('form', { name: 'SO-0002' })).toBeVisible()
  expect((sent[0] as { lines: unknown[] }).lines).toEqual([{ itemId: 'bread', quantity: 2, unitPrice: 1000, note: null, dueDate: '2041-03-05' },
    { itemId: 'cake', quantity: 1, unitPrice: 1, note: null }])

  // The list shows the next day and that there are two; the dates of the confirmed order move with a reason.
  const row = page.getByRole('table', { name: 'Sales orders' }).getByRole('row', { name: /SO-0001/ })
  await expect(row).toContainText('2041-03-05')
  await expect(row).toContainText('2 due dates')
  await row.getByRole('button', { name: 'Open SO-0001' }).click()
  const dates = page.getByRole('region', { name: 'Due dates' })
  await dates.getByRole('button', { name: 'Change due dates' }).click()
  const save = dates.getByRole('button', { name: 'Save due dates' })
  await dates.getByLabel('Reason to move the dates').fill('oven')
  await expect(save).toBeDisabled()
  await dates.getByLabel('Line 2 · CAKE').fill('2041-03-25')
  await save.click()
  await expect(dates.getByRole('list', { name: 'Due date changes' })).toContainText("Line 2: the order's date → 2041-03-25 · oven")
  expect(moved).toEqual([{ expectedVersion: 1, dueDate: '2041-03-20', lines: [{ lineId: 'l2', dueDate: '2041-03-25' }], reason: 'oven' }])
})
