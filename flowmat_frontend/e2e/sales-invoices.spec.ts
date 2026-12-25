import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Sales invoices (ADR-056): the company's details with a business number that fails its check digit are stopped; a customer's
// shipments are chosen and the screen adds them up in whole won with the tax cut to the won; the invoice is issued with one
// request id, printed with both sides, and the period's invoices download as CSV.
test('sales invoices: company details, invoice from shipments, print, tax export', async ({ page }) => {
  const projectId = 'prj-bill'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let profile: Record<string, unknown> | null = null
  let issued = false
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: '220-81-62517', representative: 'Kim', contactName: null, phone: null, email: null, address: '1 Mill Road',
    paymentTermsDays: 30, note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z',
    updatedBy: null, updatedAt: null }
  const invoice = { invoiceId: 'inv-1', projectId, invoiceNumber: 'INV-0001', status: 'issued', taxType: 'taxable',
    issueDate: '2041-09-05', dueDate: '2041-10-05', partnerId: 'bakery', partnerName: 'Bakery', partnerBusinessNumber: '220-81-62517',
    partnerRepresentative: 'Kim', partnerAddress: '1 Mill Road', companyName: 'Mill Works', companyBusinessNumber: '123-45-67891',
    companyRepresentative: 'Lee', companyAddress: null, supplyAmount: 6204, taxAmount: 620, totalAmount: 6824, paidAmount: 0, balance: 6824, note: null,
    lines: [
      { lineId: 'il-1', lineNo: 1, shipmentId: 'sh-1', shipmentNumber: 'SH-0001', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
        quantity: 3, unitPrice: 1234.5, supplyAmount: 3704 },
      { lineId: 'il-2', lineNo: 2, shipmentId: 'sh-2', shipmentNumber: 'SH-0002', itemCode: 'CAKE', itemName: 'Cake', unitCode: 'ea',
        quantity: 2.5, unitPrice: 999.99, supplyAmount: 2500 }],
    createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/period-closes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && pathname === `/api/billing-profiles/${projectId}`) return ok(route, profile)
    if (method === 'PUT' && pathname === `/api/billing-profiles/${projectId}`) {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      profile = { projectId, ...body, businessNumber: '123-45-67891', version: 0, updatedBy: 'demo-owner', updatedAt: '2041-09-05T09:00:00Z' }
      return ok(route, profile)
    }
    if (method === 'GET' && pathname === '/api/sales-invoices/candidates') {
      return ok(route, issued ? [] : [
        { shipmentId: 'sh-2', shipmentNumber: 'SH-0002', orderNumber: 'SO-0001', customerReference: null, shippedOn: '2041-09-04', lines: 1, supplyAmount: 2500 },
        { shipmentId: 'sh-1', shipmentNumber: 'SH-0001', orderNumber: 'SO-0001', customerReference: null, shippedOn: '2041-09-03', lines: 1, supplyAmount: 3704 }])
    }
    if (method === 'GET' && pathname === '/api/sales-invoices') return ok(route, issued ? [invoice] : [])
    if (method === 'GET' && pathname === '/api/sales-invoices/inv-1') return ok(route, invoice)
    if (method === 'POST' && pathname === '/api/sales-invoices') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      issued = true
      return ok(route, invoice)
    }
    // The journal export (ADR-061): the default account codes, then the CSV.
    if (method === 'GET' && pathname === `/api/accounting-profiles/${projectId}`) {
      return ok(route, { projectId, receivableAccount: '108', revenueAccount: '401', outputVatAccount: '255', purchaseAccount: '153',
        inputVatAccount: '135', payableAccount: '251', bankAccount: '103', cashAccount: '101', notesReceivableAccount: '110',
        notesPayableAccount: '252', version: 0 })
    }
    if (method === 'PUT' && pathname === `/api/accounting-profiles/${projectId}`) {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      return ok(route, { projectId, ...body, version: 1 })
    }
    if (method === 'GET' && pathname === '/api/accounting-export') {
      return route.fulfill({ status: 200, contentType: 'text/csv', body: 'date,voucher_number\n2041-09-05,INV-0001\n' })
    }
    if (method === 'GET' && pathname === '/api/sales-invoices/tax-export') {
      return route.fulfill({ status: 200, contentType: 'text/csv', body: 'invoice_number,issue_date\nINV-0001,2041-09-05\n' })
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing`)
  const company = page.getByRole('form', { name: 'Company details' })
  await expect(company.getByText('Enter your business details once; every invoice shows them.')).toBeVisible({ timeout: 15_000 })
  await company.getByLabel('Company name').fill('Mill Works')
  await company.getByLabel('Business number').fill('123-45-67890')
  await company.getByRole('button', { name: 'Save company details' }).click()
  await expect(company.getByRole('alert')).toHaveText(
    'Business number 123-45-67890 does not pass its check digit; check it against the registration.')
  await company.getByLabel('Business number').fill('123-45-67891')
  await company.getByLabel('Representative').fill('Lee')
  await company.getByRole('button', { name: 'Save company details' }).click()
  await expect(company.getByRole('status')).toHaveText('Saved.')
  expect(sent[0]).toEqual({ path: `/api/billing-profiles/${projectId}`, body: { companyName: 'Mill Works', businessNumber: '1234567891',
    representative: 'Lee', address: null, businessType: null, businessItem: null, email: null, expectedVersion: null } })

  // Under 1400 px the entry form is opened from the screen's head.
  await page.getByRole('button', { name: 'New invoice' }).click()
  const draft = page.getByRole('region', { name: 'New invoice' })
  await expect(draft.getByLabel('Customer')).toBeFocused()
  await draft.getByLabel('Customer').selectOption('bakery')
  await draft.getByLabel(/SH-0001/).check()
  await draft.getByLabel(/SH-0002/).check()
  await expect(draft.getByLabel('Invoice amounts')).toHaveText('Supply 6,204 · Tax 620 · Total 6,824')
  await draft.getByLabel('Issue date').fill('2041-09-05')
  await draft.getByRole('button', { name: 'Issue invoice' }).click()
  await expect(draft.getByRole('status')).toHaveText('INV-0001 issued.')
  expect(sent[1]).toEqual({ path: '/api/sales-invoices', body: { projectId, partnerId: 'bakery', shipmentIds: ['sh-1', 'sh-2'],
    issueDate: '2041-09-05', taxType: 'taxable', note: null, requestId: expect.any(String) } })
  const list = page.getByRole('table', { name: 'Invoices' })
  await expect(list.getByRole('row', { name: /INV-0001/ }).getByRole('cell').first()).toHaveText('INV-0001')
  await expect(list.getByRole('row', { name: /INV-0001/ })).toContainText('6,824')

  const exporting = page.getByRole('region', { name: 'Tax invoice export' })
  const download = page.waitForEvent('download')
  await exporting.getByRole('button', { name: 'Download CSV' }).click()
  expect((await download).suggestedFilename()).toMatch(/^sales-invoices-.*\.csv$/)

  const accounting = page.getByRole('region', { name: 'Accounting export' })
  await accounting.getByText('Account codes', { exact: true }).click()
  const codes = accounting.getByRole('form', { name: 'Account codes' })
  await expect(codes.getByLabel('매출', { exact: true })).toHaveValue('401')
  await codes.getByLabel('매출', { exact: true }).fill('4010')
  await codes.getByRole('button', { name: 'Save account codes' }).click()
  await expect(codes.getByRole('status')).toHaveText('Saved.')
  expect(sent.at(-1)).toEqual({ path: `/api/accounting-profiles/${projectId}`, body: expect.objectContaining({ revenueAccount: '4010',
    receivableAccount: '108', expectedVersion: 0 }) })
  const journal = page.waitForEvent('download')
  await accounting.getByRole('button', { name: 'Download journal CSV' }).click()
  expect((await journal).suggestedFilename()).toMatch(/^journal-.*\.csv$/)

  await list.getByRole('link', { name: 'Print' }).click()
  await expect(page.getByRole('heading', { name: 'Invoice INV-0001' })).toBeVisible()
  await expect(page.getByRole('definition').filter({ hasText: 'Mill Works' })).toHaveCount(1)
  await expect(page.getByLabel('Buyer')).toContainText('220-81-62517')
  await expect(page.getByLabel('Invoice amounts', { exact: true })).toContainText('6,824')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
