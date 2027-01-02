import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// What a customer calls our items (ADR-119): kept per customer, used to add a quote line, and printed beside ours only when a line
// has one. Self-made fixtures.
test('sales: a customer code is kept, adds a line, and is on the delivery note', async ({ page }) => {
  const projectId = 'prj-codes'
  const item = (itemId: string) => ({ itemId, projectId, itemCode: itemId.toUpperCase(), itemName: itemId, itemType: 'finished_good',
    resourceCategory: null, resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' })
  const codes: Record<string, unknown>[] = []
  const line = (lineNo: number, itemId: string, customerItemCode: string | null) => ({ lineId: `l${lineNo}`, lineNo, orderLineId: `o${lineNo}`,
    itemId, itemCode: itemId.toUpperCase(), itemName: itemId, unitCode: 'ea', inventoryId: 'i', lotNo: null, location: 'FG', quantity: 1,
    unitPrice: 1000, lineValue: 1000, customerItemCode, customerItemName: customerItemCode ? 'Loaf' : null })
  const note = (shipmentId: string, lines: unknown[]) => ({ shipmentId, projectId, shipmentNumber: shipmentId.toUpperCase(), status: 'shipped',
    salesOrderId: 'so-1', orderNumber: 'SO-0001', partnerId: 'bakery', partnerName: 'Bakery', customerReference: null, shippedOn: '2041-03-01',
    note: null, shipmentValue: 1000, lines })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/items') return ok(route, [item('bread'), item('cake')])
    if (pathname === '/api/partners') return ok(route, [{ partnerId: 'bakery', projectId, partnerName: 'Bakery', customer: true,
      supplier: false, active: true, version: 0 }])
    if (pathname === '/api/partners/bakery') return ok(route, { partnerId: 'bakery', partnerName: 'Bakery' })
    if (pathname.startsWith('/api/billing-profiles/')) return ok(route, null)
    if (pathname === '/api/customer-item-codes' && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      expect(body).toEqual({ projectId, partnerId: 'bakery', itemId: 'bread', customerItemCode: 'B-100', customerItemName: 'Loaf' })
      const added = { ...body, codeId: 'c1', itemCode: 'BREAD', itemName: 'bread', version: 0 }
      codes.push(added)
      return ok(route, added)
    }
    if (pathname === '/api/customer-item-codes') return ok(route, codes)
    if (pathname === '/api/sales-shipments/sh-1') return ok(route, note('sh-1', [line(1, 'bread', 'B-100'), line(2, 'cake', null)]))
    if (pathname === '/api/sales-shipments/sh-2') return ok(route, note('sh-2', [line(1, 'bread', null)]))
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByText('Customer item codes', { exact: true }).click()
  await page.getByLabel('Item codes customer').selectOption('bakery')
  await expect(page.getByText('No item codes for this customer yet.')).toBeVisible()
  await page.getByLabel('New code item').selectOption('bread')
  await page.getByLabel("New customer's code").fill(' B-100 ')
  await page.getByLabel("New customer's name").fill('Loaf')
  await page.getByRole('button', { name: 'Add code', exact: true }).click()
  await expect(page.getByLabel("Customer's code for BREAD", { exact: true })).toHaveValue('B-100')

  const form = page.getByRole('form', { name: 'New quote' })
  await expect(form.getByLabel("Add by customer's code")).toHaveCount(0)
  await form.getByRole('combobox', { name: 'Customer', exact: true }).selectOption('bakery')
  const entry = form.getByLabel("Add by customer's code")
  await entry.fill('B-1')
  await entry.press('Enter')
  await expect(form.getByText('This customer has no item code B-1.')).toBeVisible()
  await entry.fill('b-100')
  await entry.press('Enter')
  await expect(form.getByLabel('Line 1 item')).toHaveValue('bread')
  await expect(form.getByText("Customer's code: B-100 · Loaf")).toBeVisible()

  await page.goto(`/projects/${projectId}/sales/shipments/sh-1`)
  const lines = page.getByRole('table', { name: 'Delivery note lines' })
  await expect(lines.getByRole('columnheader', { name: 'Your item' })).toBeVisible()
  await expect(lines.getByRole('row', { name: /BREAD/ })).toContainText('B-100 · Loaf')
  await page.goto(`/projects/${projectId}/sales/shipments/sh-2`)
  await expect(lines.getByRole('row', { name: /BREAD/ })).toBeVisible()
  await expect(lines.getByRole('columnheader')).toHaveCount(7)
})
