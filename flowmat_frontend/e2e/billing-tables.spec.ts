import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

// A 1280px window with the menu open, a partner name of thirty characters and amounts over a hundred million: every button
// of a list of documents is inside it and every column's name is on one line.
test.use({ timezoneId: 'UTC', locale: 'ko-KR', viewport: { width: 1280, height: 900 } })

const name = '주식회사 예시식품가공유통 수도권 남부물류지점'
const document = (prefix: string, status: string) => (at: number) => ({ invoiceId: `${prefix}${at}`, invoiceNumber: `${prefix}-000${at}`, status,
  taxType: 'taxable', issueDate: '2041-10-05', dueDate: '2041-11-05', partnerId: 'b', partnerName: name, supplierInvoiceNumber: 'S-2041-000123',
  supplyAmount: 112345678, taxAmount: 11234567, totalAmount: 123580245, paidAmount: 100000000, creditedAmount: 0, balance: 23580245, lines: [] })
const payment = { paymentId: 'p', paymentNumber: 'RCV-0001', partnerName: name, receivedOn: '2041-10-05', paidOn: '2041-10-05',
  amount: 123580245, unapplied: 100000000, method: 'bank_transfer', reference: '예시 적요', status: 'recorded',
  allocations: [{ invoiceId: 'INV1', invoiceNumber: 'INV-0001', amount: 23580245, live: true }] }

test('billing lists keep their buttons and headers inside a 1280px window', async ({ page }) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/sales-invoices') return ok(route, [document('INV', 'issued')(1)])
    if (pathname === '/api/purchase-invoices') return ok(route, [document('PIN', 'recorded')(1)])
    if (pathname === '/api/customer-payments' || pathname === '/api/supplier-payments') return ok(route, [payment])
    return ok(route, [])
  })
  await mockedLogin(page)
  for (const [path, tables] of [['billing', ['매출 전표']], ['billing/payables', ['매입 전표 목록', '지급 목록']],
    ['billing/receivables', ['입금 목록']]] as [string, string[]][]) {
    await page.goto(`/projects/prj-wide/${path}`)
    for (const label of tables) {
      const table = page.getByRole('table', { name: label })
      await expect(table).toBeVisible()
      const found = await table.evaluate((element) => {
        const right = element.parentElement!.getBoundingClientRect().right
        const lines = (of: Element) => {
          const range = window.document.createRange()
          range.selectNodeContents(of)
          return new Set([...range.getClientRects()].map((one) => Math.round(one.top))).size
        }
        return {
          outside: [...element.querySelectorAll('button, a, input')].filter((one) => one.getBoundingClientRect().right > right + 0.5).length,
          broken: [...element.querySelectorAll('thead th')].filter((one) => !one.querySelector(':scope > .sr-only') && lines(one) > 1).map((one) => one.textContent),
        }
      })
      expect(found, label).toEqual({ outside: 0, broken: [] })
    }
    await expectAccessible(page)
  }
})
