import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Planning production from a confirmed order line (ADR-055): the flows that make the item are offered; the preview warns when
// it ends after the due date and asks for a supplier for the shortages; the confirmation names the line as its demand, and the
// line then shows its work order. The suggestion (ADR-065) lists the line until its work order and the free stock cover it, opens
// the order from the list and starts the plan at what is left: 8 ordered, 1 free in stock, so 7.
test('sales order plan: from an order line to a work order that names it', async ({ page }) => {
  const projectId = 'prj-plan'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let planned = false
  const order = () => ({ salesOrderId: 'so-1', projectId, orderNumber: 'SO-0001', status: 'confirmed', partnerId: 'bakery',
    partnerName: 'Bakery', customerReference: null, orderDate: '2041-09-01', dueDate: '2041-09-10', note: null, orderValue: 8000,
    lines: [{ lineId: 'ol-1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 8,
      unitPrice: 1000, lineValue: 8000, note: null, shippedQuantity: 0,
      workOrders: planned ? [{ workOrderId: 'wo-1', workOrderNumber: 'WO-0001', status: 'draft', targetQuantity: 7 }] : [] }],
    version: 1, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null, confirmedBy: 'demo-owner',
    confirmedAt: '2041-09-01T10:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null, shipping: 'none' })
  const target = { workflowId: 'wf-1', workflowName: 'Bake bread', revisionId: 'rev-3', revisionNo: 3, processId: 'p-bake',
    processName: 'Bake', processIoId: 'io-bread', portName: 'Bread', unit: 'ea', terminal: true }
  const suggestion = () => ({ salesOrderId: 'so-1', orderNumber: 'SO-0001', partnerName: 'Bakery', dueDate: '2041-09-10',
    lineId: 'ol-1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: 8, shippedQuantity: 0,
    leftToShip: 8, openWorkOrderQuantity: planned ? 7 : 0, fromStock: 1, toPlan: planned ? 0 : 7 })
  const plan = { revisionId: 'rev-3', target: 7, targetUnit: 'ea', feasible: true, buildable: null,
    requirements: [{ at: 'io-flour', processId: 'p-bake', itemId: 'flour', itemName: 'Flour', needed: 4, available: 1, shortage: 3,
      unit: 'kg', trace: [] }], nodes: [], limits: [], assumptions: [], basis: { revisionId: 'rev-3', available: { flour: 1 } },
    finishAt: '2041-09-12T15:00:00Z' }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    const { searchParams } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/items', '/api/sales-shipments'].includes(pathname)) {
      return ok(route, [])
    }
    // Nothing came back here (ADR-069).
    if (method === 'GET' && pathname === '/api/sales-returns') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-orders') return ok(route, [order()])
    // Asked once the plan's work order is made (ADR-055 decision 7).
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/open-work-orders') {
      return ok(route, [{ lineNo: 1, workOrderId: 'wo-1', workOrderNumber: 'WO-0001', status: 'draft', itemCode: 'BREAD', itemName: 'Bread',
        unitCode: 'ea', targetQuantity: 7, producedQuantity: 0, blockedBy: null }])
    }
    // Nothing to hold here (ADR-066).
    if (method === 'GET' && /^\/api\/sales-orders\/[^/]+\/reservation-options$/.test(pathname)) {
      return ok(route, { salesOrderId: pathname.split('/')[3], orderNumber: 'SO-0001', lines: [] })
    }
    if (method === 'GET' && pathname === '/api/sales-order-plan-suggestions') {
      sent.push({ path: `${pathname}?${searchParams.toString()}`, body: {} })
      return ok(route, [suggestion()])
    }
    if (method === 'GET' && pathname === '/api/sales-orders/so-1/shipping-options') {
      return ok(route, { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [] })
    }
    if (method === 'GET' && pathname === '/api/plan-targets' && searchParams.get('itemId') === 'bread') return ok(route, [target])
    if (method === 'POST' && pathname === '/api/workflows/wf-1/plan-previews') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      return ok(route, plan)
    }
    if (method === 'POST' && pathname === '/api/workflows/wf-1/plan-confirmations') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      planned = true
      return ok(route, { requestId: 'r', revisionId: 'rev-3', workOrderId: 'wo-1', purchaseOrderIds: ['po-1'] })
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  const toPlan = page.getByRole('table', { name: 'Lines to plan' })
  await expect(toPlan).toContainText('SO-0001 · 1', { timeout: 15_000 })
  await expect(toPlan).toContainText('Bakery')
  await expect(toPlan.getByRole('row').nth(1)).toContainText('8 ea')
  await expect(toPlan.getByRole('row').nth(1).getByRole('cell').nth(5)).toHaveText('7')
  await toPlan.getByRole('button', { name: 'Plan SO-0001 line 1' }).click()
  const production = page.getByRole('region', { name: 'Production' })
  const line = production.getByRole('group', { name: 'Production for line 1' })
  await expect(line).toContainText('Line 1: BREAD · Bread — 8 left to make')
  await expect(line.getByRole('note', { name: 'Suggestion for line 1' }))
    .toHaveText('Plan 7 more: 0 coming from work orders, 1 from free stock.')
  await line.getByRole('button', { name: 'Plan production' }).click()
  await expect(line.getByLabel('Flow and output').locator('option:checked')).toHaveText('Bake bread · Bake · Bread (rev 3)')
  await expect(line.getByLabel('Quantity to make')).toHaveValue('7')
  await line.getByRole('button', { name: 'Preview plan' }).click()

  const result = line.getByRole('status', { name: 'Plan for line 1' })
  await expect(result).toContainText('The flow can make it.')
  await expect(result).toContainText('Ends after the due date 2041-09-10.')
  await expect(result).toContainText('Short: Flour 3 kg')
  const posted = () => sent.filter((one) => one.path.startsWith('/api/workflows/'))
  expect(posted()[0]).toEqual({ path: '/api/workflows/wf-1/plan-previews', body: { target: { processIoId: 'io-bread', quantity: 7 } } })
  await expect(result.getByRole('button', { name: 'Confirm plan' })).toBeDisabled()
  await result.getByLabel('Supplier for the shortages').fill('Mill Co')
  await result.getByRole('button', { name: 'Confirm plan' }).click()

  await expect(line.getByRole('list', { name: 'Work orders for line 1' })).toContainText('WO-0001 · draft · 7')
  await expect(line).toContainText('1 left to make')
  // Covered now: the work order brings 7 and the free stock 1, so the line leaves the list.
  await expect(line.getByRole('note', { name: 'Suggestion for line 1' }))
    .toHaveText('Covered: 7 coming from work orders, 1 from free stock.')
  await expect(page.getByRole('region', { name: 'Lines to plan' })).toHaveCount(0)
  expect(sent.map((one) => one.path)).toContain('/api/sales-order-plan-suggestions?projectId=prj-plan&salesOrderId=so-1')
  expect(posted()[1]).toEqual({ path: '/api/workflows/wf-1/plan-confirmations', body: { target: { processIoId: 'io-bread', quantity: 7 },
    basis: { revisionId: 'rev-3', available: { flour: 1 } }, requestId: expect.any(String), supplierName: 'Mill Co',
    demand: { type: 'sales_order_line', id: 'ol-1' } } })
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
