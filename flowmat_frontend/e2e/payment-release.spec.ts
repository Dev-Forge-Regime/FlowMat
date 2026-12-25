import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { onAsk } from './support/ask'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Taking a payment's money back off an invoice (ADR-092), on both sides: what will change is shown first, the amount and one
// request id are sent, and a repeat of the same amount reuses the id while another amount gets a new one.
for (const side of [
  { name: 'customer', path: 'billing/receivables', api: '/api/customer-payments', number: 'RCV-0001', date: 'receivedOn', invoice: 'INV-0001' },
  { name: 'supplier', path: 'billing/payables', api: '/api/supplier-payments', number: 'PAY-0001', date: 'paidOn', invoice: 'PIN-0001' },
]) {
  test(`release a ${side.name} payment from an invoice`, async ({ page }) => {
    const asked: string[] = []
    let agree = false
    await onAsk(page, (dialog) => {
      asked.push(dialog.message())
      return agree ? dialog.accept() : dialog.dismiss()
    })
    const projectId = 'prj-release'
    const sent: { path: string; body: { invoiceId: string; amount: number; requestId: string } }[] = []
    let onInvoice = 8800
    let fail = true
    const method = side.name === 'supplier' ? 'offset' : 'bank_transfer'
    const payment = () => ({ paymentId: 'pay-1', projectId, paymentNumber: side.number, status: 'recorded', partnerId: 'p',
      partnerName: 'Partner', [side.date]: '2041-09-05', amount: 8800, allocated: onInvoice, unapplied: 8800 - onInvoice,
      method, reference: null, note: null, createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z',
      cancelledBy: null, cancelledAt: null, cancelReason: null, refunded: 0, credits: [],
      // A part released earlier and the part kept are shown as one amount.
      allocations: [
        { allocationId: 'a-0', invoiceId: 'inv-1', invoiceNumber: side.invoice, amount: 9999, live: false, createdAt: '2041-09-05T09:00:00Z' },
        { allocationId: 'a-1', invoiceId: 'inv-1', invoiceNumber: side.invoice, amount: onInvoice - 800, live: onInvoice > 0, createdAt: '2041-09-05T09:00:00Z' },
        { allocationId: 'a-2', invoiceId: 'inv-1', invoiceNumber: side.invoice, amount: 800, live: onInvoice > 0, createdAt: '2041-09-05T09:00:00Z' },
      ] })
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const request = route.request()
      const pathname = mockedPath(request)
      if (await answerAuth(route, pathname)) return
      if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
      if (pathname === `${side.api}/pay-1/releases`) {
        const body = request.postDataJSON() as { invoiceId: string; amount: number; requestId: string }
        sent.push({ path: pathname, body })
        if (fail) {
          fail = false
          return route.fulfill({ status: 500, contentType: 'application/json',
            body: JSON.stringify({ success: false, data: null, message: 'Lost on the way.' }) })
        }
        onInvoice -= body.amount
        return ok(route, payment())
      }
      if (pathname === side.api) return ok(route, [payment()])
      return ok(route, [])
    })
    await mockedLogin(page)
    await page.goto(`/projects/${projectId}/${side.path}`)
    const list = page.getByRole('table', { name: side.name === 'supplier' ? 'Supplier payment list' : 'Payment list' })
    await expect(list).toContainText(`${side.invoice} 8,800`, { timeout: 15_000 })
    const name = `Release ${side.invoice} from ${side.number}`
    await list.getByRole('button', { name }).click()
    const form = list.getByRole('group', { name })
    await expect(form).toContainText('Leave it empty to release all 8,800.')
    await expect(form.getByText('The return credit this offset used stays used.')).toHaveCount(side.name === 'supplier' ? 1 : 0)
    await form.getByLabel('Amount (won)').fill('9000')
    await expect(form.getByRole('button', { name: 'Release it' })).toBeDisabled()
    await form.getByLabel('Amount (won)').fill('3000')
    // Refusing the question sends nothing.
    await form.getByRole('button', { name: 'Release it' }).click()
    await expect.poll(() => asked.length).toBe(1)
    expect(asked[0]).toContain(`3,000 comes off ${side.invoice}`)
    expect(asked[0]).toContain(`The money stays on ${side.number}, on no invoice.`)
    expect(sent).toEqual([])
    agree = true
    await form.getByRole('button', { name: 'Release it' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Lost on the way.' })).toBeVisible()
    await form.getByRole('button', { name: 'Release it' }).click()
    await expect(list).toContainText(`${side.invoice} 5,800`)
    await expect(form).toHaveCount(0)
    expect(sent.map((one) => [one.body.invoiceId, one.body.amount])).toEqual([['inv-1', 3000], ['inv-1', 3000]])
    expect(sent[1].body.requestId).toBe(sent[0].body.requestId)
    // Left empty, all that is still on the invoice.
    await list.getByRole('button', { name }).click()
    await form.getByRole('button', { name: 'Release it' }).click()
    // While the question is up the screen behind it is inert, so wait for the request itself first.
    await expect.poll(() => sent.length).toBe(3)
    await expect(list.getByRole('button', { name })).toHaveCount(0)
    expect(sent[2].body.amount).toBe(5800)
    expect(sent[2].body.requestId).not.toBe(sent[1].body.requestId)
  })
}
