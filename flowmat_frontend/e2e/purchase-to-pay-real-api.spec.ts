import { expect, test } from '@playwright/test'
import { disposableProject } from './support/disposableProject'

test.skip(process.env.REAL_API_E2E !== '1' || process.env.FLOWMAT_FEATURE_E2E_DISPOSABLE !== '1',
  'Requires an explicitly disposable backend database')
test.use({ viewport: { width: 1600, height: 1000 }, trace: 'off', locale: 'en-US' })

/**
 * The standalone ERP journey from purchase to payment (docs/architecture/adr/ADR-050-erp-stands-alone-editions.md decision 1,
 * ADR-058): flour is ordered at a price and received in two goes, the supplier's invoice is recorded from both receipts on the
 * payables screen with its total checked, and a payment, an offset with a return credit (ADR-068) and a payment leave nothing owed.
 */
test('standalone ERP: order, receive, record the supplier invoice, pay until nothing is owed', async ({ page }) => {
  test.setTimeout(120_000)
  const fixture = await disposableProject(page, 'Purchase-journey')
  const { projectId, api } = fixture
  let completed = false
  try {
    const tag = Date.now().toString(36).toUpperCase()
    const supplierName = `Mill Co ${tag}`
    const supplier = (await api<{ partnerId: string }>('POST', '/partners', { projectId, partnerName: supplierName, customer: false,
      supplier: true, businessNumber: '220-81-62517', paymentTermsDays: 30 })).partnerId
    const flour = (await api<{ itemId: string }>('POST', '/items', { projectId, itemCode: `PP-FLOUR-${tag}`, itemName: 'Flour',
      itemType: 'raw_material', unitId: 'unit_kg' })).itemId
    const draft = await api<{ purchaseOrderId: string }>('POST', '/purchase-orders', { projectId, supplierName,
      lines: [{ itemId: flour, quantity: 10, unitPrice: 1234.5 }] })
    const order = await api<{ purchaseOrderId: string; orderNumber: string; lines: { lineId: string }[] }>('POST',
      `/purchase-orders/${draft.purchaseOrderId}/order`)
    let stock = ''
    for (const quantity of [4, 6]) {
      const received = await api<{ receipts: { inventoryId: string }[] }>('POST', `/purchase-orders/${order.purchaseOrderId}/receipts`,
        { requestId: crypto.randomUUID(), lines: [{ lineId: order.lines[0].lineId, quantity, location: 'RM' }] })
      stock = received.receipts[0].inventoryId
    }

    // The supplier's invoice for both receipts: 4,938 + 7,407 supply and 1,234 tax, its total checked.
    await page.goto(`/projects/${projectId}/billing/payables`)
    await expect(page.getByText('Nothing is owed to suppliers.')).toBeVisible({ timeout: 15_000 })
    // Under 1400 px the entry form is opened from the screen's head.
    await page.getByRole('button', { name: 'Record an invoice or payment' }).click()
    const bill = page.getByRole('form', { name: 'Record a supplier invoice' })
    await bill.getByRole('combobox', { name: 'Supplier', exact: true }).selectOption(supplier)
    await bill.getByLabel(new RegExp(`${order.orderNumber} · PP-FLOUR-${tag} · 4`)).check()
    await bill.getByLabel(new RegExp(`${order.orderNumber} · PP-FLOUR-${tag} · 6`)).check()
    await expect(bill.getByLabel('Invoice amounts')).toHaveText('Supply 12,345 · Tax 1,234 · Total 13,579')
    await bill.getByLabel("Supplier's invoice number").fill(`T-${tag}`)
    await bill.getByLabel("Supplier's total").fill('13579')
    await bill.getByRole('button', { name: 'Record supplier invoice' }).click()
    await expect(bill.getByRole('status')).toHaveText('PIN-0001 recorded.')
    const owed = page.getByRole('table', { name: 'Payables' })
    await expect(owed.getByRole('row', { name: new RegExp(supplierName) })).toContainText('13,579')

    // 1 kg went back after the bill and Mill credited 1,579 for it (ADR-068).
    const returned = await api<{ returns: { returnId: string }[] }>('POST', `/purchase-orders/${order.purchaseOrderId}/returns`, {
      requestId: crypto.randomUUID(), lineId: order.lines[0].lineId, inventoryId: stock, quantity: 1, reason: 'Wet bag', replacement: false })
    const returnId = returned.returns[0].returnId
    await api('POST', `/purchase-orders/${order.purchaseOrderId}/returns/${returnId}/credit`, { amount: 1579, creditNote: `CN-${tag}` })

    // 10,000 on the screen, 1,579 settled with the credit on the screen, the rest by the API: nothing is owed.
    const pay = page.getByRole('form', { name: 'Record a payment to a supplier' })
    await pay.getByRole('combobox', { name: 'Supplier', exact: true }).selectOption(supplier)
    await pay.getByLabel('Amount (won)').fill('10000')
    await expect(pay.getByLabel('Amount on PIN-0001')).toHaveValue('10000')
    await pay.getByRole('button', { name: 'Record payment' }).click()
    await expect(pay.getByRole('status')).toHaveText('PAY-0001 recorded.')
    await expect(owed.getByRole('row', { name: new RegExp(supplierName) })).toContainText('3,579')
    const offset = page.getByRole('form', { name: 'Settle with return credits' })
    await offset.getByRole('combobox', { name: 'Supplier', exact: true }).selectOption(supplier)
    await expect(offset.getByLabel(`Use of the credit on ${order.orderNumber}`)).toHaveValue('1579')
    await offset.getByRole('button', { name: 'Record the offset' }).click()
    await expect(offset.getByRole('status')).toHaveText('PAY-0002 recorded.')
    await expect(offset).toContainText('This supplier has no return credit left to use.')
    await expect(owed.getByRole('row', { name: new RegExp(supplierName) })).toContainText('2,000')
    const rest = await api<{ allocated: number }>('POST', '/supplier-payments', { projectId, partnerId: supplier,
      paidOn: new Date().toISOString().slice(0, 10), amount: 2000, method: 'bank_transfer', reference: null, note: null,
      allocations: null, requestId: `journey-${tag}` })
    expect(rest.allocated).toBe(2000)
    await page.reload()
    await expect(page.getByText('Nothing is owed to suppliers.')).toBeVisible()
    const invoices = await api<{ balance: number; paidAmount: number; supplierInvoiceNumber: string }[]>('GET',
      `/purchase-invoices?projectId=${projectId}`)
    expect(invoices).toHaveLength(1)
    expect(invoices[0]).toMatchObject({ balance: 0, paidAmount: 13579, supplierInvoiceNumber: `T-${tag}` })
    completed = true
  } finally {
    await fixture.dispose(completed)
  }
})
