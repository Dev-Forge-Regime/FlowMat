import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// A credit note to print (ADR-070, ADR-094): the invoice it amends, the reason, both parties as the invoice recorded them, its
// lines and what it takes off; a cancelled one says so. On a phone nothing but the table scrolls sideways.
for (const kind of ['return', 'allowance'] as const) {
  test(`print a ${kind} credit note`, async ({ page }) => {
    const projectId = 'prj-print'
    const cancelled = kind === 'allowance'
    const invoice = { invoiceId: 'inv-1', projectId, invoiceNumber: 'INV-0001', status: 'issued', taxType: 'taxable',
      issueDate: '2041-09-05', dueDate: '2041-10-05', partnerId: 'bakery', partnerName: 'Bakery',
      partnerBusinessNumber: '220-81-62517', partnerRepresentative: 'Kim Example', partnerAddress: '1 Example Road',
      companyName: 'Mill Works', companyBusinessNumber: '123-45-67891', companyRepresentative: 'Lee Example',
      companyAddress: '2 Example Road', supplyAmount: 8000, taxAmount: 800, totalAmount: 8800, lines: [] }
    const note = { creditNoteId: 'cn-1', projectId, creditNumber: 'CN-0001', status: cancelled ? 'cancelled' : 'issued',
      invoiceId: 'inv-1', invoiceNumber: 'INV-0001', issueDate: '2041-09-07', supplyAmount: 2000, taxAmount: 200,
      totalAmount: 2200, reason: 'Torn bags', cancelReason: cancelled ? 'Wrong price' : null, kind,
      lines: [{ lineId: 'l-1', lineNo: 1, returnId: cancelled ? null : 'rt-1', returnNumber: cancelled ? null : 'RT-0001',
        itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea', quantity: cancelled ? null : 2, unitPrice: cancelled ? null : 1000,
        supplyAmount: 2000 }] }
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const pathname = mockedPath(route.request())
      if (await answerAuth(route, pathname)) return
      if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
      if (pathname === '/api/sales-invoices') return ok(route, [invoice])
      if (pathname === '/api/sales-credit-notes') return ok(route, [note])
      return ok(route, [])
    })
    await mockedLogin(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/projects/${projectId}/billing/invoices/inv-1/credit-notes/cn-1`)

    await expect(page.getByRole('heading', { name: 'Credit note CN-0001' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('note')).toHaveText(cancelled ? ['Cancelled: Wrong price'] : [])
    await expect(page.getByLabel('Seller')).toContainText('Mill Works')
    await expect(page.getByLabel('Buyer')).toContainText('220-81-62517')
    const facts = page.locator('dl', { hasText: 'Original invoice' })
    await expect(facts).toContainText('INV-0001 · 2041-09-05')
    await expect(facts).toContainText('Torn bags')
    const lines = page.getByRole('table', { name: 'Credit note lines' })
    await expect(lines).toContainText('BREAD · Bread')
    await expect(lines.getByRole('columnheader', { name: 'Return' })).toHaveCount(cancelled ? 0 : 1)
    await expect(page.getByLabel('Credit amounts')).toContainText('2,200')
    // A return names how much at what price; a price reduction has neither. The same on paper, without the screen's buttons.
    for (const name of ['Quantity', 'Unit price']) {
      await expect(lines.getByRole('columnheader', { name })).toHaveCount(cancelled ? 0 : 1)
    }
    await page.emulateMedia({ media: 'print' })
    await expect(lines.getByRole('columnheader', { name: 'Quantity' })).toHaveCount(cancelled ? 0 : 1)
    await expect(page.getByRole('button', { name: 'Print' })).toBeHidden()
    await expect(page.getByRole('group', { name: 'Theme mode' })).toBeHidden()
  })
}
