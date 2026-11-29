import { expect, test } from '@playwright/test'
import { disposableProject } from './support/disposableProject'

test.skip(process.env.REAL_API_E2E !== '1' || process.env.FLOWMAT_FEATURE_E2E_DISPOSABLE !== '1',
  'Requires an explicitly disposable backend database')
test.use({ viewport: { width: 1600, height: 1000 }, trace: 'off', locale: 'en-US' })

/**
 * The standalone ERP journey from quote to shipment (docs/architecture/adr/ADR-050-erp-stands-alone-editions.md decision 1,
 * ADR-054), with no process flow: a customer is added on the partner screen, a quote is written and confirmed, the order ships
 * from LOT stock earliest expiry first, the stock goes down by what left, the delivery note shows the customer, and the shipment
 * is invoiced with its tax (ADR-056).
 */
test('standalone ERP: quote, confirm, ship from LOT stock, delivery note', async ({ page }) => {
  test.setTimeout(120_000)
  const fixture = await disposableProject(page, 'Sales-journey')
  const { projectId, api } = fixture
  let completed = false
  try {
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

    // Shipped from the suggested stock: the LOT that expires first, then the next.
    const shipping = page.getByRole('region', { name: 'Shipping' })
    const line = shipping.getByRole('group', { name: 'Ship line 1' })
    await expect(line.getByLabel('Line 1 stock 1')).toHaveValue(soon)
    await expect(line.getByLabel('Line 1 stock 2')).toHaveValue(late)
    await expect(line.getByLabel('Line 1 quantity 2')).toHaveValue('3')
    await shipping.getByRole('button', { name: 'Ship', exact: true }).click()
    await expect(shipping.getByText('Everything on this order has shipped.')).toBeVisible()
    expect((await api<{ quantity: number }>('GET', `/inventories/${soon}`)).quantity).toBe(0)
    expect((await api<{ quantity: number }>('GET', `/inventories/${late}`)).quantity).toBe(2)
    const orders = await api<{ shipping: string }[]>('GET', `/sales-orders?projectId=${projectId}`)
    expect(orders[0].shipping).toBe('full')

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
    completed = true
  } finally {
    await fixture.dispose(completed)
  }
})
