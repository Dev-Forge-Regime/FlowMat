import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Receipts with no supplier invoice (ADR-101), with made-up rows: listed apart from what is owed, with what has no price
// told, and repeated for the chosen supplier on the ledger as a figure in no balance.
test('payables: what was received with no invoice is listed by supplier and owed nowhere', async ({ page }) => {
  const projectId = 'prj-unbilled'
  const receipt = (id: string, supplyAmount: number | null, returnedOnLine = 0) => ({ receiptId: id, purchaseOrderId: 'po',
    orderNumber: 'PO-0007', lineNo: 1, itemCode: 'FLOUR', itemName: 'Flour', unitCode: 'kg', quantity: 3,
    unitPrice: supplyAmount == null ? null : supplyAmount / 3, supplyAmount, lotNo: null, receivedOn: '2041-09-02', returnedOnLine })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') {
      return ok(route, [{ partnerId: 'mill', projectId, partnerName: 'Mill Co', customer: false, supplier: true, active: true,
        businessNumber: null, representative: null, address: null, version: 0 }])
    }
    if (pathname === '/api/purchase-invoices/unbilled') {
      return ok(route, [
        { partnerId: 'mill', partnerName: 'Mill Co', receiptCount: 53, supplyAmount: 3000, unpricedCount: 1,
          oldestReceivedOn: '2041-09-02', receipts: [receipt('a', 3000, 1), receipt('b', null)] },
        { partnerId: null, partnerName: null, receiptCount: 1, supplyAmount: 900, unpricedCount: 0,
          oldestReceivedOn: '2041-09-02', receipts: [receipt('c', 900)] },
      ])
    }
    if (pathname === '/api/partner-ledger') {
      return ok(route, { partnerId: 'mill', partnerName: 'Mill Co', side: 'payable', from: '2041-09-01', to: '2041-09-30',
        openingBalance: 0, entries: [], closingBalance: 0,
        current: { balance: 0, invoiceBalance: 0, unapplied: 0, unusedReturnCredit: 0 } })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/payables`)

  const section = page.getByRole('region', { name: 'Received with no invoice' })
  await expect(section).toContainText('They are in no balance above.')
  const table = section.getByRole('table', { name: 'Receipts with no invoice by supplier' })
  await expect(table).toContainText('Mill Co')
  await expect(table).toContainText('1 with no price left out')
  await expect(table).toContainText('No supplier named')
  await table.getByText('53 receipts').click()
  await expect(table).toContainText('1 kg returned on this line')
  await expect(table).toContainText('no price on the order')
  await expect(table).toContainText('and 51 more, newer')

  await page.goto(`/projects/${projectId}/billing/ledger?side=payable&partner=mill&from=2041-09-01&to=2041-09-30`)
  const now = page.getByRole('region', { name: 'As of now' })
  await expect(now).toContainText('Received with no invoice now (in no balance)')
  await expect(now).toContainText('3,000')
})
