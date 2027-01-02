import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

type Order = Record<string, unknown> & { salesOrderId: string; version: number; status: string; lines: Record<string, unknown>[] }

// Quotes and sales orders (ADR-053): a line without a quantity is stopped before it is sent; a quote is saved, changed from the
// version it was opened at, confirmed under its number once saved, and cancelled with a reason.
test('sales orders: quote, change, confirm, cancel', async ({ page }) => {
  const projectId = 'prj-sales'
  const orders: Order[] = []
  const sent: { path: string; body: Record<string, unknown> }[] = []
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
    note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null }
  const saved = (body: Record<string, unknown>, base: Partial<Order>): Order => {
    const lines = (body.lines as Record<string, unknown>[]).map((line, at) => {
      const item = items.find((one) => one.itemId === line.itemId)
      return { lineId: `l${at + 1}`, lineNo: at + 1, itemId: line.itemId, itemCode: item?.itemCode, itemName: item?.itemName,
        unitCode: 'ea', quantity: line.quantity, unitPrice: line.unitPrice, lineValue: Number(line.quantity) * Number(line.unitPrice),
        note: line.note }
    })
    return { salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'quote', partnerName: 'Bakery', version: 0,
      createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', confirmedBy: null, confirmedAt: null, cancelledBy: null,
      cancelledAt: null, cancelReason: null, ...base, ...body, lines,
      orderValue: lines.reduce((sum, line) => sum + Number(line.lineValue), 0) }
  }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    // Nothing came back here (ADR-069).
    if (method === 'GET' && pathname === '/api/sales-returns') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && pathname === '/api/items') return ok(route, items)
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, orders)
    // Nothing is left to plan here (ADR-065).
    // Nothing to hold here (ADR-066).
    if (method === 'GET' && /^\/api\/sales-orders\/[^/]+\/reservation-options$/.test(pathname)) {
      return ok(route, { salesOrderId: pathname.split('/')[3], orderNumber: 'SO-0001', lines: [] })
    }
    // No customer prices here (ADR-072).
    if (pathname === '/api/customer-item-codes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-prices/tiers') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-order-plan-suggestions') return ok(route, [])
    // A confirmed order shows its shipping panel (ADR-054); nothing is in stock here.
    if (method === 'GET' && pathname === '/api/sales-shipments') return ok(route, [])
    if (method === 'GET' && pathname.endsWith('/shipping-options')) {
      return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [] })
    }
    if (method === 'POST' && pathname === '/api/sales-orders') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      orders.unshift(saved(body, {}))
      return ok(route, orders[0])
    }
    const order = orders.find((one) => pathname.startsWith(`/api/sales-orders/${one.salesOrderId}`))
    if (order) {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      const at = orders.indexOf(order)
      if (method === 'PUT') orders[at] = saved(body, { ...order, version: order.version + 1 })
      else if (pathname.endsWith('/confirm')) orders[at] = { ...order, status: 'confirmed', version: order.version + 1, confirmedBy: 'demo-owner' }
      else if (pathname.endsWith('/cancel')) orders[at] = { ...order, status: 'cancelled', version: order.version + 1, cancelReason: body.reason }
      return ok(route, orders[at])
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await expect(page.getByText('No quotes yet. Write the first one.')).toBeVisible({ timeout: 15_000 })

  const form = page.getByRole('form', { name: 'New quote' })
  await form.getByRole('combobox', { name: 'Customer', exact: true }).selectOption('bakery')
  await form.getByLabel('Order date').fill('2041-09-01')
  await form.getByLabel('Due date').fill('2041-09-15')
  await form.getByLabel('Line 1 item').selectOption('bread')
  await form.getByLabel('Line 1 quantity').fill('0')
  await form.getByLabel('Line 1 unit price').fill('1500.5')
  await form.getByRole('button', { name: 'Add quote' }).click()
  await expect(page.getByRole('alert')).toHaveText('Line 1: the quantity is more than 0, with at most four decimals.')
  expect(sent).toEqual([])

  await form.getByLabel('Line 1 quantity').fill('10')
  await form.getByRole('button', { name: 'Add line' }).click()
  await form.getByLabel('Line 2 item').selectOption('cake')
  await form.getByLabel('Line 2 quantity').fill('2.5')
  await form.getByLabel('Line 2 unit price').fill('0')
  await expect(form.getByLabel('Total')).toHaveText('Total: 15,005')
  await form.getByRole('button', { name: 'Add quote' }).click()
  const quote = page.getByRole('form', { name: 'SO-0001' })
  await expect(quote.getByRole('heading')).toHaveText('SO-0001 · Quote')
  expect(sent[0]).toEqual({ path: '/api/sales-orders', body: { projectId, partnerId: 'bakery', customerReference: null,
    orderDate: '2041-09-01', dueDate: '2041-09-15', note: null, lines: [
      { itemId: 'bread', quantity: 10, unitPrice: 1500.5, note: null }, { itemId: 'cake', quantity: 2.5, unitPrice: 0, note: null }] } })
  const list = page.getByRole('table', { name: 'Sales orders' })
  await expect(list.getByRole('row', { name: /SO-0001/ }).getByRole('cell'))
    .toHaveText(['SO-0001', 'Bakery', 'Quote', '2041-09-01', '2041-09-15', '15,005'])

  // A changed quote is saved before it is confirmed, from the version it was opened at.
  await quote.getByLabel('Line 1 quantity').fill('12')
  await expect(quote.getByRole('button', { name: 'Confirm order' })).toBeDisabled()
  await quote.getByRole('button', { name: 'Save quote' }).click()
  await expect(quote.getByRole('button', { name: 'Confirm order' })).toBeEnabled()
  expect(sent[1]).toEqual({ path: '/api/sales-orders/so-1', body: expect.objectContaining({ expectedVersion: 0 }) })
  await quote.getByRole('button', { name: 'Confirm order' }).click()
  await expect(quote.getByRole('heading')).toHaveText('SO-0001 · Confirmed')
  expect(sent[2]).toEqual({ path: '/api/sales-orders/so-1/confirm', body: { expectedVersion: 1 } })
  await expect(quote.getByLabel('Line 1 quantity')).toBeDisabled()
  await expect(quote.getByRole('button', { name: 'Save quote' })).toHaveCount(0)

  // Cancelled with a reason.
  await expect(quote.getByRole('button', { name: 'Cancel order' })).toBeDisabled()
  await quote.getByLabel('Reason to cancel').fill('Customer chose another')
  await quote.getByRole('button', { name: 'Cancel order' }).click()
  await expect(quote.getByRole('heading')).toHaveText('SO-0001 · Cancelled')
  await expect(quote.getByText('Cancelled: Customer chose another')).toBeVisible()
  expect(sent[3]).toEqual({ path: '/api/sales-orders/so-1/cancel', body: { expectedVersion: 2, reason: 'Customer chose another' } })
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
  await expectAccessible(page)
})

// A quote's line in the form's column: the item's name is read whole and × stays inside, at a phone's width too.
for (const width of [1280, 390]) {
  test(`sales orders: a long item name and a large amount fit a quote line at ${width}px`, async ({ page }) => {
    const itemName = '스테인리스 육각 볼트 M8x40 SUS304'
    await page.setViewportSize({ width, height: 900 })
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const pathname = mockedPath(route.request())
      if (await answerAuth(route, pathname)) return
      if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
      if (pathname === '/api/items') {
        return ok(route, [{ itemId: 'bolt', projectId: 'prj-wide', itemCode: 'I0', itemName, itemType: 'finished_good',
          resourceCategory: null, resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' }])
      }
      return ok(route, [])
    })
    await mockedLogin(page)
    await page.goto('/projects/prj-wide/sales')
    const form = page.getByRole('form', { name: 'New quote' })
    await form.getByRole('button', { name: 'Add line' }).click({ timeout: 15_000 })
    for (const n of [1, 2]) {
      await form.getByLabel(`Line ${n} item`).selectOption('bolt')
      await form.getByLabel(`Line ${n} quantity`).fill('12000')
      await form.getByLabel(`Line ${n} unit price`).fill('125000')
    }
    const lines = form.getByRole('table', { name: 'Lines' })
    await expect(lines.getByRole('row')).toHaveCount(3)
    await expect(lines).toContainText('1,500,000,000')
    // The chosen option's text, measured in the select's own font, has room beside the arrow.
    expect(await form.getByLabel('Line 1 item').evaluate((select: HTMLSelectElement) => {
      const context = document.createElement('canvas').getContext('2d')!
      context.font = getComputedStyle(select).font
      return context.measureText(select.selectedOptions[0].text).width + 24 <= select.clientWidth
    })).toBe(true)
    for (const n of [1, 2]) {
      expect(await form.getByRole('button', { name: `Remove line ${n}` }).evaluate((button) =>
        button.getBoundingClientRect().right <= button.closest('.ui-scroll-x')!.getBoundingClientRect().right + 1)).toBe(true)
    }
    expect(await lines.evaluate((table) => table.parentElement!.scrollWidth <= table.parentElement!.clientWidth + 1)).toBe(true)
  })
}
