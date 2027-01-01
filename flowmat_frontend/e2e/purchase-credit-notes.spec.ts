import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Self-made fixtures only.
const invoice = { invoiceId: 'pin', projectId: 'prj-pcn', invoiceNumber: 'PIN-0001', status: 'recorded', taxType: 'taxable',
  issueDate: '2041-09-02', dueDate: '2041-09-02', partnerId: 'mill', partnerName: 'Mill Co', partnerBusinessNumber: null,
  supplierInvoiceNumber: 'M-1', supplyAmount: 10000, taxAmount: 1000, totalAmount: 11000, paidAmount: 11000, balance: 0,
  note: null, lines: [], createdBy: 'u', createdAt: '2041-09-02T00:00:00Z', cancelledBy: null, cancelledAt: null, cancelReason: null }

function refuse(route: import('@playwright/test').Route, status: number, message: string) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ success: false, data: null, message }) })
}

test('payables: a supplier credit note releases a payment, asks about a credit and is cancelled', async ({ page }) => {
  const asked: Record<string, unknown>[] = []
  let notes: Record<string, unknown>[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/purchase-invoices/pin/credit-lines') {
      return ok(route, [{ lineId: 'line', lineNo: 1, orderNumber: 'PO-1', itemCode: 'SALT', itemName: 'Salt', supplyAmount: 10000,
        creditedAmount: 0, leftAmount: 10000 }])
    }
    if (pathname === '/api/purchase-credit-notes/preview') {
      return ok(route, { supplyAmount: 2000, taxAmount: 200, totalAmount: 2200, owed: 0, shortfall: 2200, wholeInvoice: false,
        releases: [{ paymentId: 'pay', paymentNumber: 'PAY-0001', paidOn: '2041-09-03', onInvoice: 11000, amount: 2200 }] })
    }
    if (pathname === '/api/purchase-credit-notes' && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      asked.push(body)
      if (!body.confirmSeparate) {
        return refuse(route, 409, 'A return credit on PO-1 has 1000 left and may be the same return; use it, or send confirmSeparate if it is another.')
      }
      notes = [{ creditNoteId: 'pcn', creditNumber: 'PCN-0001', status: 'recorded', invoiceId: 'pin', issueDate: '2041-09-05',
        supplierCreditNumber: null, supplyAmount: 2000, taxAmount: 200, totalAmount: 2200, reason: 'Wet bags', freesReceipts: false }]
      return ok(route, notes[0])
    }
    if (pathname === '/api/purchase-credit-notes/pcn/cancel') {
      notes = [{ ...notes[0], status: 'cancelled' }]
      return ok(route, notes[0])
    }
    if (pathname === '/api/purchase-credit-notes') return ok(route, notes)
    if (pathname === '/api/supplier-credits') {
      return ok(route, [{ returnId: 'r', purchaseOrderId: 'po', orderNumber: 'PO-1', itemId: 'salt', lotNo: null,
        returnedQuantity: 1, creditNote: 'RC-1', creditedAt: '2041-09-04T00:00:00Z', creditAmount: 1000, usedAmount: 0, leftAmount: 1000 }])
    }
    if (pathname === '/api/purchase-invoices') return ok(route, [invoice])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-pcn/billing/payables')
  await page.getByRole('button', { name: 'Credit note for PIN-0001' }).click()
  const panel = page.getByRole('region', { name: 'Credit notes for PIN-0001' })
  await panel.getByLabel('Amount off line 1').fill('2,000')
  await panel.getByLabel('Reason', { exact: true }).fill('Wet bags')
  await expect(panel.getByRole('group', { name: 'Supplier payments to release' })).toContainText('PAY-0001')
  await panel.getByRole('button', { name: 'Release payments and record credit note' }).click()
  await expect(panel.getByRole('alert')).toContainText('may be the same return')
  await panel.getByLabel('The return credit is for a different return').check()
  await panel.getByRole('button', { name: 'Release payments and record credit note' }).click()
  await expect(panel.getByRole('status')).toContainText('PCN-0001 recorded.')
  expect(asked[1].releases).toEqual([{ paymentId: 'pay', amount: 2200 }])
  expect(asked[1].lines).toEqual([{ invoiceLineId: 'line', supplyAmount: 2000 }])
  expect(asked[1].requestId).not.toBe(asked[0].requestId)
  await panel.getByLabel('Reason to cancel PCN-0001').fill('Entered twice')
  await panel.getByRole('button', { name: 'Cancel credit note' }).click()
  await expect(panel.getByRole('table', { name: 'Supplier credit notes' })).toContainText('Cancelled')
})

test('payables: money a supplier gave back is recorded from an unapplied payment', async ({ page }) => {
  const asked: Record<string, unknown>[] = []
  let lose = true
  let refunds: Record<string, unknown>[] = []
  const payment = { paymentId: 'pay', projectId: 'prj-pcn', paymentNumber: 'PAY-0001', status: 'recorded', partnerId: 'mill',
    partnerName: 'Mill Co', paidOn: '2041-09-03', amount: 5000, allocated: 2000, unapplied: 3000, method: 'bank_transfer',
    reference: null, note: null, allocations: [], createdBy: 'u', createdAt: '2041-09-03T00:00:00Z', cancelledBy: null,
    cancelledAt: null, cancelReason: null }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/supplier-refunds' && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      asked.push(body)
      if (lose) {
        lose = false
        return refuse(route, 500, 'Lost on the way.')
      }
      refunds = [{ refundId: 'srf', refundNumber: 'SRF-0001', status: 'recorded', paymentNumber: 'PAY-0001', refundedOn: '2041-09-06',
        partnerName: 'Mill Co', amount: 1000, method: 'bank_transfer', reason: 'Overpaid' }]
      return ok(route, refunds[0])
    }
    if (pathname === '/api/supplier-refunds') return ok(route, refunds)
    if (pathname === '/api/supplier-payments') return ok(route, [payment])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-pcn/billing/payables')
  const section = page.getByRole('region', { name: 'Money back from suppliers' })
  await section.getByLabel('Payment the money came back from').selectOption('pay')
  await section.getByLabel('Amount received back').fill('1,000')
  await section.getByLabel('Why the money came back').fill('Overpaid')
  await section.getByRole('button', { name: 'Record money back' }).click()
  await expect(section.getByRole('alert')).toContainText('Lost on the way.')
  await section.getByRole('button', { name: 'Record money back' }).click()
  await expect(section.getByRole('table')).toContainText('SRF-0001')
  expect(asked[1]).toEqual(asked[0])
  expect(asked[1].amount).toBe(1000)
})

test('payables: money back pages, is found by either number and is never read whole', async ({ page }) => {
  const refunds = Array.from({ length: 130 }, (_, index) => 130 - index).map((n) => ({ refundId: `r${n}`, refundNumber: `SRF-${String(n).padStart(4, '0')}`,
    status: 'recorded', paymentNumber: `PAY-${String(n + 500).padStart(4, '0')}`, refundedOn: '2041-09-06', partnerName: 'Mill Co', amount: 1000,
    method: 'bank_transfer', reason: 'Overpaid' }))
  const whole: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (new URL(route.request().url()).pathname === '/api/supplier-refunds') whole.push(route.request().url())
    return ok(route, pathname === '/api/supplier-refunds' ? refunds : [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-pcn/billing/payables')
  const section = page.getByRole('region', { name: 'Money back from suppliers' })
  const rows = section.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(101)
  await section.getByRole('button', { name: 'Show more' }).click()
  await expect(rows).toHaveCount(131)
  await section.getByLabel('Search money back').fill('pay-0507')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(1)).toContainText('SRF-0007')
  await section.getByLabel('Search money back').fill('nothing')
  await expect(section.getByText('No money back matches.')).toBeVisible()
  await expect(section.getByLabel('Search money back')).toHaveValue('nothing')
  expect(whole).toEqual([])
})
