import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Settling with return credits (ADR-068): the supplier's credits are listed with what is left, all of it to start; the offset is
// their sum and names the credits it uses; once used up, nothing is left to settle with.
test('supplier credit offset: settle an invoice with a return credit', async ({ page }) => {
  const projectId = 'prj-offset'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let used = false
  const supplier = { partnerId: 'mill', projectId, partnerCode: null, partnerName: 'Mill Co', customer: false, supplier: true,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: 30,
    note: null, active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null }
  // Every read differs a little, as a list that has moved on does.
  let reads = 0
  const credits = () => [{ returnId: 'ret-1', purchaseOrderId: 'po-1', orderNumber: 'PO-0001', itemId: 'flour', lotNo: null,
    returnedQuantity: 4 + reads++, creditNote: 'CN-7', creditedAt: '2041-09-04T09:00:00Z', creditAmount: 4000, usedAmount: used ? 4000 : 0,
    leftAmount: used ? 0 : 4000 }]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    const { searchParams } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/purchase-invoices', '/api/payables',
      '/api/supplier-payments', '/api/supplier-refunds'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/purchase-invoices/unbilled') return ok(route, [])
    if (method === 'GET' && pathname === '/api/period-closes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [supplier])
    if (method === 'GET' && pathname === '/api/purchase-invoices/candidates') return ok(route, [])
    if (method === 'GET' && pathname === '/api/supplier-credits' && searchParams.get('partnerId') === 'mill') return ok(route, credits())
    if (method === 'POST' && pathname === '/api/supplier-payments') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      used = true
      return ok(route, { paymentId: 'pay-1', projectId, paymentNumber: 'PAY-0001', status: 'recorded', partnerId: 'mill',
        partnerName: 'Mill Co', paidOn: body.paidOn, amount: 4000, allocated: 4000, unapplied: 0, method: 'offset', reference: null,
        note: null, allocations: [], createdBy: 'demo-owner', createdAt: '2041-09-20T09:00:00Z', cancelledBy: null, cancelledAt: null,
        cancelReason: null, credits: [{ returnId: 'ret-1', orderNumber: 'PO-0001', creditNote: 'CN-7', amount: 4000, live: true }] })
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await page.clock.install()
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/payables`)
  // Under 1400 px the entry form is opened from the screen's head.
  await page.getByRole('button', { name: 'Record an invoice or payment' }).click()
  const form = page.getByRole('form', { name: 'Settle with return credits' })
  await form.getByLabel('Supplier').selectOption('mill', { timeout: 15_000 })
  const uses = form.getByRole('group', { name: 'Credits to use' })
  await expect(uses).toContainText('PO-0001 · CN-7 · 4,000 left of 4,000')
  await expect(uses.getByLabel('Use of the credit on PO-0001')).toHaveValue('4000')
  // More than is left is refused before anything is sent.
  await uses.getByLabel('Use of the credit on PO-0001').fill('4001')
  await form.getByRole('button', { name: 'Record the offset' }).click()
  await expect(form.getByRole('alert')).toHaveText('Only 4,000 is left of the credit on PO-0001.')
  // What was typed stays when the credits are read again, as on coming back to the window.
  await uses.getByLabel('Use of the credit on PO-0001').fill('1500')
  const again = page.waitForResponse((response) => response.url().includes('/api/supplier-credits'))
  await page.clock.fastForward(31_000)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
  await again
  await expect(uses.getByLabel('Use of the credit on PO-0001')).toHaveValue('1500')
  await uses.getByLabel('Use of the credit on PO-0001').fill('4000')
  await expect(uses.getByLabel('Offset total')).toHaveText('Offset: 4,000')
  await form.getByRole('button', { name: 'Record the offset' }).click()

  await expect(form.getByRole('status')).toHaveText('PAY-0001 recorded.')
  await expect(form).toContainText('This supplier has no return credit left to use.')
  expect(sent).toEqual([{ path: '/api/supplier-payments', body: { projectId, partnerId: 'mill', paidOn: expect.any(String), amount: 4000,
    method: 'offset', reference: null, note: null, allocations: null, requestId: expect.any(String),
    credits: [{ returnId: 'ret-1', amount: 4000 }] } }])
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
