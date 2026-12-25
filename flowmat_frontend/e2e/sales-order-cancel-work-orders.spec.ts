import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Cancelling an order with its open work orders (ADR-055 decision 7): they are listed with none chosen, one that has started says
// why it cannot be, a refusal changes nothing and reads the list again, and the chosen one is cancelled with the order.
test('sales order cancel: choose which open work orders go with it', async ({ page }) => {
  const projectId = 'prj-end'
  const sent: Record<string, unknown>[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let cancelled = false
  // WO-0003 is started by someone else while the order is open on the screen.
  let started = false
  const order = () => ({ salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: cancelled ? 'cancelled' : 'confirmed',
    partnerId: 'bakery', partnerName: 'Bakery', customerReference: null, orderDate: '2041-09-01', dueDate: null, note: null, orderValue: 8000,
    lines: [{ lineId: 'ol-1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 8,
      unitPrice: 1000, lineValue: 8000, note: null, shippedQuantity: 0, reservedQuantity: 0, reservations: [],
      workOrders: [{ workOrderId: 'wo-1', workOrderNumber: 'WO-0001', status: cancelled ? 'cancelled' : 'draft', targetQuantity: 5 },
        { workOrderId: 'wo-2', workOrderNumber: 'WO-0002', status: 'in_progress', targetQuantity: 3 },
        { workOrderId: 'wo-3', workOrderNumber: 'WO-0003', status: started ? 'in_progress' : 'approved', targetQuantity: 2 }] }],
    version: cancelled ? 4 : 3, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null,
    confirmedBy: 'demo-owner', confirmedAt: '2041-09-01T10:00:00Z', cancelledBy: null, cancelledAt: null,
    cancelReason: cancelled ? 'Customer stopped' : null, shipping: 'none' })
  const openWorkOrder = (n: number, status: string, targetQuantity: number, producedQuantity: number) => ({ lineNo: 1, workOrderId: `wo-${n}`,
    workOrderNumber: `WO-000${n}`, status, itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', targetQuantity, producedQuantity,
    blockedBy: status === 'in_progress' ? 'started' : null })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/items', '/api/sales-shipments',
      '/api/partners', '/api/sales-order-plan-suggestions', '/api/plan-targets', '/api/sales-returns'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [order()])
    if (method === 'GET' && /^\/api\/sales-orders\/so-1\/(reservation|shipping)-options$/.test(pathname)) {
      return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [] })
    }
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/open-work-orders') {
      return ok(route, [openWorkOrder(1, 'draft', 5, 0), openWorkOrder(2, 'in_progress', 3, 1),
        openWorkOrder(3, started ? 'in_progress' : 'approved', 2, 0)])
    }
    if (method === 'POST' && pathname === '/api/sales-orders/so-1/cancel') {
      const body = request.postDataJSON() as { cancelWorkOrderIds?: string[] }
      sent.push(body)
      if (body.cancelWorkOrderIds?.includes('wo-3')) {
        started = true
        return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
          message: 'Work order WO-0003 cannot move from in_progress to cancelled.' }) })
      }
      cancelled = true
      return ok(route, order())
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByRole('button', { name: 'Open SO-0001' }).click({ timeout: 15_000 })
  const form = page.getByRole('form', { name: 'SO-0001' })
  const table = form.getByRole('table', { name: 'Work orders still open' })
  await expect(table.getByRole('row')).toHaveCount(4)
  for (const box of await table.getByRole('checkbox').all()) await expect(box).not.toBeChecked()
  const second = table.getByRole('row').filter({ hasText: 'WO-0002' })
  await expect(second).toContainText('in progress')
  await expect(second).toContainText('It has started, so it is finished, not cancelled.')
  await expect(second.getByRole('cell').nth(3)).toHaveText('3 ea')
  await expect(second.getByRole('cell').nth(4)).toHaveText('1 ea')
  await expect(second.getByRole('checkbox')).toBeDisabled()

  // One of the two has started since: the refusal is shown, nothing is cancelled, and that one can no longer be chosen.
  await table.getByLabel('Cancel WO-0001 too').check()
  await table.getByLabel('Cancel WO-0003 too').check()
  await form.getByLabel('Reason to cancel').fill('Customer stopped')
  await form.getByRole('button', { name: 'Cancel order' }).click()
  await expect(form.getByRole('alert')).toHaveText('Work order WO-0003 cannot move from in_progress to cancelled.')
  await expect(form.getByRole('heading', { level: 2 })).toHaveText('SO-0001 · Confirmed')
  await expect(table.getByLabel('Cancel WO-0003 too')).toBeDisabled()
  await expect(table.getByLabel('Cancel WO-0003 too')).not.toBeChecked()
  await expect(table.getByLabel('Cancel WO-0001 too')).toBeChecked()

  await form.getByRole('button', { name: 'Cancel order' }).click()
  await expect(form.getByRole('heading', { level: 2 })).toHaveText('SO-0001 · Cancelled')
  await expect(form.getByRole('status')).toHaveText('Cancelled with the order: WO-0001')
  await expect(table).toHaveCount(0)
  expect(sent).toEqual([
    { expectedVersion: 3, reason: 'Customer stopped', cancelWorkOrderIds: ['wo-1', 'wo-3'] },
    { expectedVersion: 3, reason: 'Customer stopped', cancelWorkOrderIds: ['wo-1'] },
  ])
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
