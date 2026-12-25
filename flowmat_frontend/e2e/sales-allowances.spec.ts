import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// A price reduction with nothing coming back (ADR-094): an amount per invoice line up to what is left, tax down, a reason, and the
// request id kept over a lost answer. A paid invoice shows which payment comes off first.
for (const paid of [false, true]) {
  test(`sales allowance: reduce a line of ${paid ? 'a paid' : 'an open'} invoice`, async ({ page }) => {
    const projectId = 'prj-allowance'
    const sent: Record<string, unknown>[] = []
    let issued = false
    const invoice = () => ({ invoiceId: 'inv-1', projectId, invoiceNumber: 'INV-0001', status: 'issued', taxType: 'taxable',
      issueDate: '2041-09-05', dueDate: '2041-10-05', partnerId: 'bakery', partnerName: 'Bakery', partnerBusinessNumber: null,
      partnerRepresentative: null, partnerAddress: null, companyName: 'Mill Works', companyBusinessNumber: '123-45-67891',
      companyRepresentative: null, companyAddress: null, supplyAmount: 8000, taxAmount: 800, totalAmount: 8800,
      paidAmount: paid ? 8800 : 0, balance: paid ? 0 : issued ? 7695 : 8800, note: null, lines: [], createdBy: 'demo-owner',
      createdAt: '2041-09-05T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null, creditedAmount: issued ? 1105 : 0 })
    const note = { creditNoteId: 'cn-1', projectId, creditNumber: 'CN-0001', status: 'issued', invoiceId: 'inv-1',
      invoiceNumber: 'INV-0001', issueDate: '2041-09-07', partnerId: 'bakery', partnerName: 'Bakery', taxType: 'taxable',
      supplyAmount: 1005, taxAmount: 100, totalAmount: 1105, reason: 'Dented bags', kind: 'allowance', lines: [],
      createdBy: 'demo-owner', createdAt: '2041-09-07T09:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const request = route.request()
      const pathname = mockedPath(request)
      if (await answerAuth(route, pathname)) return
      if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
      if (pathname.startsWith('/api/billing-profiles/') || pathname.startsWith('/api/accounting-profiles/')) return ok(route, null)
      if (pathname === '/api/sales-invoices') return ok(route, [invoice()])
      if (pathname === '/api/sales-invoices/inv-1/allowance-lines') {
        return ok(route, [{ invoiceLineId: 'line-1', lineNo: 1, shipmentNumber: 'SH-0001', itemCode: 'BREAD', itemName: 'Bread',
          unitCode: 'ea', quantity: 8, unitPrice: 1000, supplyAmount: 8000, creditedSupply: issued ? 1005 : 0,
          leftSupply: issued ? 6995 : 8000 }])
      }
      if (pathname === '/api/sales-credit-notes/preview') {
        return ok(route, { supplyAmount: 1005, taxAmount: 100, totalAmount: 1105, owed: 0, shortfall: 1105, releasable: true,
          releases: [{ paymentId: 'pay-1', paymentNumber: 'RCV-0001', receivedOn: '2041-09-06', onInvoice: 8800, amount: 1105 }] })
      }
      if (pathname === '/api/sales-credit-notes' && request.method() === 'POST') {
        sent.push(request.postDataJSON() as Record<string, unknown>)
        if (sent.length === 1) {
          return route.fulfill({ status: 500, contentType: 'application/json',
            body: JSON.stringify({ success: false, data: null, message: 'Lost on the way.' }) })
        }
        issued = true
        return ok(route, note)
      }
      if (pathname === '/api/sales-credit-notes') return ok(route, issued ? [note] : [])
      return ok(route, [])
    })

    await mockedLogin(page)
    await page.goto(`/projects/${projectId}/billing`)
    await page.getByRole('button', { name: 'More actions for INV-0001' }).click({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Credit note on INV-0001' }).click()
    const panel = page.getByRole('region', { name: 'Credit notes for INV-0001' })
    await panel.getByRole('button', { name: 'Reduce the price instead' }).click()
    const form = panel.getByRole('group', { name: 'Price reduction' })
    await expect(form).toContainText('1. Bread · billed 8,000 · 8,000 left')
    await form.getByLabel('Amount off line 1').fill('8001')
    await form.getByRole('button', { name: 'Issue price reduction' }).click()
    await expect(form.getByRole('alert')).toHaveText('Line 1 takes whole won, more than 0 and at most 8,000.')
    await form.getByLabel('Amount off line 1').fill('1005')
    await expect(form.getByLabel('Credit amounts')).toHaveText('Supply 1,005 · Tax 100 · Total 1,105')
    await form.getByLabel('Issue date').fill('2041-09-07')
    await form.getByLabel('Reason').fill('Dented bags')
    const issue = form.getByRole('button', { name: paid ? 'Release payments and issue price reduction' : 'Issue price reduction' })
    await issue.click()
    await expect(form.getByRole('alert')).toContainText('Lost on the way.')
    await issue.click()

    await expect(panel.getByRole('table', { name: 'Credit notes' })).toContainText('CN-0001 · Price reduction')
    await expect(form).toContainText('6,995 left')
    expect(sent[0]).toEqual({ invoiceId: 'inv-1', allowances: [{ invoiceLineId: 'line-1', supplyAmount: 1005 }],
      issueDate: '2041-09-07', reason: 'Dented bags', requestId: expect.any(String),
      ...(paid ? { releases: [{ paymentId: 'pay-1', amount: 1105 }] } : {}) })
    expect(sent[1]).toEqual(sent[0])
  })
}

// One rate off the whole invoice (ADR-104): the lines are filled and sent as amounts, the reason is only suggested, and a line
// typed by hand takes the rate away.
test('sales allowance: a rate fills the lines, which are what is sent', async ({ page }) => {
  const sent: { allowances: unknown; reason: string }[] = []
  const invoice = { invoiceId: 'inv-1', projectId: 'prj-rate', invoiceNumber: 'INV-0001', status: 'issued', taxType: 'taxable',
    issueDate: '2041-09-05', dueDate: '2041-10-05', partnerId: 'b', partnerName: 'Bakery', supplyAmount: 3008, taxAmount: 300,
    totalAmount: 3308, paidAmount: 0, balance: 3308, creditedAmount: 0, lines: [] }
  const line = (n: number, left: number) => ({ invoiceLineId: `line-${n}`, lineNo: n, shipmentNumber: 'SH-0001', itemCode: 'BREAD',
    itemName: 'Bread', unitCode: 'ea', quantity: 1, unitPrice: left, supplyAmount: left, creditedSupply: 0, leftSupply: left })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname.startsWith('/api/billing-profiles/') || pathname.startsWith('/api/accounting-profiles/')) return ok(route, null)
    if (pathname === '/api/sales-invoices') return ok(route, [invoice])
    if (pathname === '/api/sales-invoices/inv-1/allowance-lines') return ok(route, [line(1, 999), line(2, 999), line(3, 1010)])
    if (pathname === '/api/sales-credit-notes' && request.method() === 'POST') {
      sent.push(request.postDataJSON() as (typeof sent)[number])
      return ok(route, { creditNumber: 'CN-0001' })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-rate/billing')
  await page.getByRole('button', { name: 'More actions for INV-0001' }).click({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Credit note on INV-0001' }).click()
  const panel = page.getByRole('region', { name: 'Credit notes for INV-0001' })
  await panel.getByRole('button', { name: 'Reduce the price instead' }).click()
  const form = panel.getByRole('group', { name: 'Price reduction' })
  const rate = form.getByLabel('Rate off the whole invoice (%)')
  await rate.fill('5')
  await expect(form.getByLabel('Amount off line 3')).toHaveValue('50')
  await expect(form.getByLabel('Reason')).toHaveValue('5% off the whole invoice')
  await expect(form.getByLabel('Credit amounts')).toHaveText('Supply 150 · Tax 15 · Total 165')
  await form.getByLabel('Amount off line 3').fill('40')
  await expect(rate).toHaveValue('')
  await expect(form.getByLabel('Amount off line 1')).toHaveValue('50')
  await expect(form.getByLabel('Reason')).toHaveValue('')
  // A reason already written is not written over.
  await form.getByLabel('Reason').fill('Agreed by phone')
  await rate.fill('10')
  await expect(form.getByLabel('Reason')).toHaveValue('Agreed by phone')
  await form.getByRole('button', { name: 'Issue price reduction' }).click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0].allowances).toEqual([{ invoiceLineId: 'line-1', supplyAmount: 100 }, { invoiceLineId: 'line-2', supplyAmount: 99 },
    { invoiceLineId: 'line-3', supplyAmount: 101 }])
  expect(sent[0].reason).toBe('Agreed by phone')
})
