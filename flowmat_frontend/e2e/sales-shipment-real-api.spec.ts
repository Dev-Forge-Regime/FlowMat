import { expect, test } from '@playwright/test'
import { disposableProject } from './support/disposableProject'

test.skip(process.env.REAL_API_E2E !== '1' || process.env.FLOWMAT_FEATURE_E2E_DISPOSABLE !== '1',
  'Requires an explicitly disposable backend database')
test.use({ viewport: { width: 1600, height: 1000 }, trace: 'off', locale: 'en-US' })

/**
 * The standalone ERP journey from quote to payment (docs/architecture/adr/ADR-050-erp-stands-alone-editions.md decision 1,
 * ADR-054), in a project whose edition is ERP alone (ADR-059), with no process flow: a customer is added on the partner screen, a
 * quote is written and confirmed, the order ships from LOT stock earliest expiry first, the stock goes down by what left, the
 * delivery note shows the customer, and the shipment is invoiced with its tax (ADR-056) and paid in two goes until nothing is owed
 * (ADR-057).
 */
test('standalone ERP: quote, confirm, ship from LOT stock, delivery note, invoice, payment', async ({ page }) => {
  test.setTimeout(120_000)
  const fixture = await disposableProject(page, 'Sales-journey')
  const { projectId, api, request } = fixture
  let completed = false
  try {
    // An ERP edition (ADR-059): no process flows and no MES, and the server refuses them.
    await api('PUT', `/projects/${projectId}/edition`, { erp: true, mes: false, flow: false, expectedVersion: 0 })
    const flows = await request('GET', `/workflows?projectId=${projectId}`)
    expect(flows.status()).toBe(403)
    expect((await flows.json()).message).toContain('leaves out process flows')
    const tag = Date.now().toString(36).toUpperCase()
    const day = (offset: number) => {
      const date = new Date()
      date.setDate(date.getDate() + offset)
      return date.toISOString().slice(0, 10)
    }
    const bread = (await api<{ itemId: string }>('POST', '/items', { projectId, itemCode: `SJ-BREAD-${tag}`, itemName: 'Bread',
      itemType: 'finished_good', unitId: 'unit_ea', lotManageYn: 'Y' })).itemId
    const stock = async (lotNo: string, expiryDate: string) => {
      const lotId = (await api<{ lotId: string }>('POST', '/lots', { projectId, itemId: bread, lotNo, expiryDate })).lotId
      return (await api<{ inventoryId: string }>('POST', '/inventories', { projectId, itemId: bread, quantity: 5, location: `FG-${lotNo}`, lotId }))
        .inventoryId
    }
    const late = await stock(`LATE-${tag}`, day(30))
    const soon = await stock(`SOON-${tag}`, day(10))

    // A customer, on the partner screen.
    await page.goto(`/projects/${projectId}/partners`)
    const partner = page.getByRole('form', { name: 'New partner' })
    await partner.getByLabel('Name').fill(`Corner Bakery ${tag}`)
    await partner.getByLabel('Business number').fill('220-81-62517')
    await partner.getByLabel('Address').fill('1 Mill Road')
    await partner.getByRole('button', { name: 'Add partner' }).click()
    await expect(page.getByRole('table', { name: 'Partners' }).getByRole('row', { name: new RegExp(`Corner Bakery ${tag}`) })).toBeVisible()
    const customer = (await api<{ partnerId: string; partnerName: string }[]>('GET', `/partners?projectId=${projectId}`))[0].partnerId

    // A quote, confirmed.
    await page.goto(`/projects/${projectId}/sales`)
    const quote = page.getByRole('form', { name: 'New quote' })
    await quote.getByRole('combobox', { name: 'Customer', exact: true }).selectOption(customer)
    await quote.getByLabel('Line 1 item').selectOption(bread)
    await quote.getByLabel('Line 1 quantity').fill('8')
    await quote.getByLabel('Line 1 unit price').fill('1200')
    await quote.getByRole('button', { name: 'Add quote' }).click()
    const order = page.getByRole('form', { name: 'SO-0001' })
    await expect(order.getByRole('heading')).toHaveText('SO-0001 · Quote')
    await order.getByRole('button', { name: 'Confirm order' }).click()
    await expect(order.getByRole('heading')).toHaveText('SO-0001 · Confirmed')

    // 3 of the later LOT held for the order (ADR-066): the record keeps them for it.
    const holding = page.getByRole('region', { name: 'Held stock' })
    const hold = holding.getByRole('group', { name: 'Hold for line 1' })
    await expect(hold.getByLabel('Line 1 stock to hold 1')).toHaveValue(soon)
    await hold.getByRole('button', { name: 'Remove stock to hold 1 of line 1' }).click()
    await expect(hold.getByLabel('Line 1 stock to hold 1')).toHaveValue(late)
    await expect(hold.getByLabel('Line 1 quantity to hold 1')).toHaveValue('3')
    await holding.getByRole('button', { name: 'Hold stock' }).click()
    await expect(holding.getByRole('list', { name: 'Stock held for SO-0001' })).toContainText(`LOT LATE-${tag} · 3 held`)
    expect((await api<{ reservedQuantity: number }>('GET', `/inventories/${late}`)).reservedQuantity).toBe(3)

    // Shipped from the suggested stock: what the order holds first, then the LOT that expires first.
    const shipping = page.getByRole('region', { name: 'Shipping' })
    const line = shipping.getByRole('group', { name: 'Ship line 1' })
    await expect(line.getByLabel('Line 1 stock 1')).toHaveValue(late)
    await expect(line.getByLabel('Line 1 quantity 1')).toHaveValue('3')
    await expect(line.getByLabel('Line 1 stock 2')).toHaveValue(soon)
    await expect(line.getByLabel('Line 1 quantity 2')).toHaveValue('5')
    await shipping.getByRole('button', { name: 'Ship', exact: true }).click()
    await expect(shipping.getByText('Everything on this order has shipped.')).toBeVisible()
    expect((await api<{ quantity: number }>('GET', `/inventories/${soon}`)).quantity).toBe(0)
    const after = await api<{ quantity: number; reservedQuantity: number }>('GET', `/inventories/${late}`)
    expect(after.quantity).toBe(2)
    expect(after.reservedQuantity).toBe(0)
    const orders = await api<{ shipping: string }[]>('GET', `/sales-orders?projectId=${projectId}`)
    expect(orders[0].shipping).toBe('full')

    // 1 of the earlier LOT came back for good (ADR-069): it is stock again in that LOT, and the order stays shipped in full.
    const returns = page.getByRole('region', { name: 'Returns' })
    const take = returns.getByRole('group', { name: 'Take back' })
    await take.getByLabel('Shipped line').selectOption({ label: `SH-0001 · SJ-BREAD-${tag} · LOT SOON-${tag} · 5 can come back` })
    await take.getByLabel('Quantity').fill('1')
    await take.getByLabel('Reason').fill('Torn bag')
    await take.getByRole('button', { name: 'Record return' }).click()
    await expect(returns.getByRole('table', { name: 'Returns of SO-0001' })).toContainText('RT-0001 · SH-0001')
    expect((await api<{ quantity: number }>('GET', `/inventories/${soon}`)).quantity).toBe(1)
    expect((await api<{ shipping: string }[]>('GET', `/sales-orders?projectId=${projectId}`))[0].shipping).toBe('full')

    // The delivery note names the customer and what left.
    await shipping.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: 'Delivery note' }).click()
    await expect(page.getByRole('heading', { name: 'Delivery note' })).toBeVisible()
    await expect(page.getByRole('definition')).toContainText(['SH-0001', 'SO-0001', `Corner Bakery ${tag}`, '220-81-62517', '1 Mill Road'])
    const lines = page.getByRole('table', { name: 'Delivery note lines' })
    await expect(lines.getByRole('row')).toHaveCount(4)
    await expect(lines.getByRole('row').last()).toContainText('9,600')

    // Invoiced from the shipment (ADR-056): 9,600 supply and 960 tax once the company's details are in.
    await api('PUT', `/billing-profiles/${projectId}`, { companyName: `Mill Works ${tag}`, businessNumber: '123-45-67891' })
    await page.goto(`/projects/${projectId}/billing`)
    // Under 1400 px the entry form is opened from the screen's head.
    await page.getByRole('button', { name: 'New invoice' }).click()
    const draft = page.getByRole('region', { name: 'New invoice' })
    await draft.getByLabel('Customer').selectOption(customer)
    await draft.getByLabel(/SH-0001/).check()
    await expect(draft.getByLabel('Invoice amounts')).toHaveText('Supply 9,600 · Tax 960 · Total 10,560')
    await draft.getByRole('button', { name: 'Issue invoice' }).click()
    await expect(draft.getByRole('status')).toHaveText('INV-0001 issued.')
    const invoices = await api<{ invoiceNumber: string; totalAmount: number; partnerBusinessNumber: string }[]>(
      'GET', `/sales-invoices?projectId=${projectId}`)
    expect(invoices).toHaveLength(1)
    expect(invoices[0].totalAmount).toBe(10560)
    expect(invoices[0].partnerBusinessNumber).toBe('220-81-62517')

    // The returned 1 comes off the invoice (ADR-070): 1,200 + 120 tax, so 9,240 is owed.
    // The row's less used actions are under More.
    await page.getByRole('button', { name: 'More actions for INV-0001' }).click()
    await page.getByRole('button', { name: 'Credit returns on INV-0001' }).click()
    const credit = page.getByRole('region', { name: 'Credit notes for INV-0001' })
    await credit.getByLabel(`RT-0001 · SH-0001 · SJ-BREAD-${tag} · 1 ea · 1,200`).check()
    await expect(credit.getByLabel('Credit amounts')).toHaveText('Supply 1,200 · Tax 120 · Total 1,320')
    await credit.getByLabel('Reason').fill('Torn bag')
    await credit.getByRole('button', { name: 'Issue credit note' }).click()
    await expect(credit.getByRole('table', { name: 'Credit notes' })).toContainText('CN-0001')

    // Paid in two goes (ADR-057): 6,000 on the receivables screen leaves 3,240 owed, and the rest settles it.
    await page.goto(`/projects/${projectId}/billing/receivables`)
    const owed = page.getByRole('table', { name: 'Receivables' })
    await expect(owed.getByRole('row', { name: new RegExp(`Corner Bakery ${tag}`) })).toContainText('9,240')
    // Under 1400 px the entry form is opened from the screen's head.
    await page.getByRole('button', { name: 'Record a payment' }).click()
    const payment = page.getByRole('form', { name: 'Record a payment' })
    await payment.getByRole('combobox', { name: 'Customer', exact: true }).selectOption(customer)
    await payment.getByLabel('Amount (won)').fill('6000')
    await expect(payment.getByLabel('Amount on INV-0001')).toHaveValue('6000')
    await payment.getByLabel('Payer or memo').fill('CORNER BAKERY')
    await payment.getByRole('button', { name: 'Record payment' }).click()
    await expect(payment.getByRole('status')).toHaveText('RCV-0001 recorded.')
    await expect(owed.getByRole('row', { name: new RegExp(`Corner Bakery ${tag}`) })).toContainText('3,240')
    const rest = await api<{ allocated: number; unapplied: number }>('POST', '/customer-payments', { projectId, partnerId: customer,
      receivedOn: day(0), amount: 3240, method: 'bank_transfer', reference: null, note: null, allocations: null,
      requestId: `journey-${tag}` })
    expect(rest).toMatchObject({ allocated: 3240, unapplied: 0 })
    await page.reload()
    await expect(page.getByText('Nobody owes anything.')).toBeVisible()
    const settled = await api<{ balance: number; paidAmount: number }[]>('GET', `/sales-invoices?projectId=${projectId}`)
    expect(settled[0]).toMatchObject({ balance: 0, paidAmount: 9240, creditedAmount: 1320 })

    // The journal for the accounting program (ADR-061): the invoice on the default codes, balanced.
    const journal = await (await request('GET', `/accounting-export?projectId=${projectId}&from=${day(-1)}&to=${day(1)}`)).text()
    expect(journal).toContain(`INV-0001,sales,1,108,외상매출금,10560,0,Corner Bakery ${tag}`)
    expect(journal).toContain('INV-0001,sales,2,401,매출,0,9600')
    expect(journal).toContain('INV-0001,sales,3,255,부가세예수금,0,960')
    expect(journal).toContain('CN-0001,sales_credit,1,401,매출,1200,0')
    expect(journal).toContain(`CN-0001,sales_credit,3,108,외상매출금,0,1320,Corner Bakery ${tag}`)
    completed = true
  } finally {
    await fixture.dispose(completed)
  }
})
