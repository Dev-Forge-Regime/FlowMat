import { expect, test } from '@playwright/test'
import { disposableProject } from './support/disposableProject'

test.skip(process.env.REAL_API_E2E !== '1' || process.env.FLOWMAT_FEATURE_E2E_DISPOSABLE !== '1',
  'Requires an explicitly disposable backend database')
test.use({ viewport: { width: 1600, height: 1000 }, trace: 'off', locale: 'en-US' })

/**
 * ERP and MES joined (docs/architecture/adr/ADR-050-erp-stands-alone-editions.md decision 2, ADR-055): a confirmed sales order
 * line plans production on the published flow that makes its item, and the draft work order it confirms names the line.
 */
test('order to plan: a confirmed order line plans a work order that names it', async ({ page }) => {
  test.setTimeout(120_000)
  const fixture = await disposableProject(page, 'Order-to-plan')
  const { projectId, api } = fixture
  let completed = false
  try {
    const tag = Date.now().toString(36).toUpperCase()
    const bread = (await api<{ itemId: string }>('POST', '/items', { projectId, itemCode: `OP-BREAD-${tag}`, itemName: 'Bread',
      itemType: 'finished_good', unitId: 'unit_ea' })).itemId
    const workflowId = (await api<{ workflowId: string }>('POST', '/workflows', { projectId, workflowName: `Bake ${tag}` })).workflowId
    const processId = (await api<{ processId: string }>('POST', '/processes', { workflowId, processName: 'Bake', nodeType: 'process' })).processId
    await api('POST', '/process-ios', { processId, direction: 'output', itemId: bread, ioName: 'Bread', quantity: 1, unit: 'ea',
      resourceType: 'product' })
    await api('PUT', `/processes/${processId}/requirements`, { requirements: [{ kind: 'time', amount: 5 }] })
    await api('POST', `/workflows/${workflowId}/revisions`)
    const customer = (await api<{ partnerId: string }>('POST', '/partners', { projectId, partnerName: `Bakery ${tag}`, customer: true }))
      .partnerId

    // A quote, confirmed on the sales screen.
    await page.goto(`/projects/${projectId}/sales`)
    const quote = page.getByRole('form', { name: 'New quote' })
    await quote.getByRole('combobox', { name: 'Customer', exact: true }).selectOption(customer)
    await quote.getByLabel('Line 1 item').selectOption(bread)
    await quote.getByLabel('Line 1 quantity').fill('6')
    await quote.getByLabel('Line 1 unit price').fill('900')
    await quote.getByRole('button', { name: 'Add quote' }).click()
    const order = page.getByRole('form', { name: 'SO-0001' })
    await order.getByRole('button', { name: 'Confirm order' }).click()
    await expect(order.getByRole('heading')).toHaveText('SO-0001 · Confirmed')

    // Planned from the line on the flow that makes bread.
    const line = page.getByRole('region', { name: 'Production' }).getByRole('group', { name: 'Production for line 1' })
    await expect(line).toContainText('6 left to make')
    // Nothing in stock and no work order yet: the suggestion (ADR-065) is all 6, and the plan starts there.
    await expect(line.getByRole('note', { name: 'Suggestion for line 1' }))
      .toHaveText('Plan 6 more: 0 coming from work orders, 0 from free stock.')
    await line.getByRole('button', { name: 'Plan production' }).click()
    await expect(line.getByLabel('Flow and output').locator('option:checked')).toContainText(`Bake ${tag} · Bake · Bread`)
    await line.getByRole('button', { name: 'Preview plan' }).click()
    const result = line.getByRole('status', { name: 'Plan for line 1' })
    await expect(result).toContainText('The flow can make it.')
    const supplier = result.getByLabel('Supplier for the shortages')
    if (await supplier.count()) await supplier.fill(`Mill ${tag}`)
    await result.getByRole('button', { name: 'Confirm plan' }).click()
    await expect(line.getByRole('list', { name: 'Work orders for line 1' })).toContainText('draft · 6')
    await expect(line).toContainText('0 left to make')
    await expect(line.getByRole('note', { name: 'Suggestion for line 1' }))
      .toHaveText('Covered: 6 coming from work orders, 0 from free stock.')

    // The work order names the line, as the order reads it back.
    const orders = await api<{ lines: { lineId: string; workOrders: { workOrderId: string; targetQuantity: number }[] }[] }[]>(
      'GET', `/sales-orders?projectId=${projectId}`)
    const made = orders[0].lines[0].workOrders
    expect(made).toHaveLength(1)
    expect(made[0].targetQuantity).toBe(6)
    completed = true
  } finally {
    await fixture.dispose(completed)
  }
})
