import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// 대손(ADR-075): 남은 받을 돈보다 큰 금액과 이유 없는 대손은 보내기 전에 멈추고, 대손은 한 request id로 보내며, 이유를 적어 취소한다.
test('sales write-offs: write off part of an invoice and cancel it', async ({ page }) => {
  const projectId = 'prj-wo'
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let writeOffs: Record<string, unknown>[] = []
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: '220-81-62517', representative: 'Kim', contactName: null, phone: null, email: null, address: '1 Mill Road',
    paymentTermsDays: 30, creditLimit: null, note: null, active: true, version: 0, createdBy: 'demo-owner',
    createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null }
  const invoice = () => {
    const off = writeOffs.filter((one) => one.status === 'issued').reduce((sum, one) => sum + Number(one.amount), 0)
    return { invoiceId: 'inv-1', projectId, invoiceNumber: 'INV-0001', status: 'issued', taxType: 'taxable', issueDate: '2041-09-05',
      dueDate: '2041-10-05', partnerId: 'bakery', partnerName: 'Bakery', partnerBusinessNumber: '220-81-62517', partnerRepresentative: 'Kim',
      partnerAddress: '1 Mill Road', companyName: 'Mill Works', companyBusinessNumber: '123-45-67891', companyRepresentative: 'Lee',
      companyAddress: null, supplyAmount: 10000, taxAmount: 1000, totalAmount: 11000, paidAmount: 1000, creditedAmount: off,
      balance: 10000 - off, note: null, lines: [], createdBy: 'demo-owner', createdAt: '2041-09-05T09:00:00Z', cancelledBy: null,
      cancelledAt: null, cancelReason: null }
  }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/period-closes') return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, [customer])
    if (method === 'GET' && pathname === `/api/billing-profiles/${projectId}`) {
      return ok(route, { projectId, companyName: 'Mill Works', businessNumber: '123-45-67891', representative: 'Lee', address: null,
        businessType: null, businessItem: null, email: null, version: 0, updatedBy: 'demo-owner', updatedAt: '2041-09-05T09:00:00Z' })
    }
    if (method === 'GET' && pathname === `/api/accounting-profiles/${projectId}`) {
      return ok(route, { projectId, receivableAccount: '108', revenueAccount: '401', outputVatAccount: '255', purchaseAccount: '153',
        inputVatAccount: '135', payableAccount: '251', bankAccount: '103', cashAccount: '101', notesReceivableAccount: '110',
        notesPayableAccount: '252', badDebtAccount: '835', version: 0 })
    }
    if (method === 'GET' && pathname === '/api/sales-invoices/candidates') return ok(route, [])
    if (method === 'GET' && pathname === '/api/sales-invoices') return ok(route, [invoice()])
    if (method === 'GET' && pathname === '/api/sales-write-offs') return ok(route, writeOffs)
    if (method === 'POST' && pathname === '/api/sales-write-offs') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      const made = { writeOffId: 'wo-1', writeOffNumber: 'WO-0001', status: 'issued', invoiceId: 'inv-1', invoiceNumber: 'INV-0001',
        writtenOffOn: body.writtenOffOn, partnerName: 'Bakery', amount: body.amount, reason: body.reason, cancelReason: null }
      writeOffs = [made]
      return ok(route, made)
    }
    if (method === 'POST' && pathname === '/api/sales-write-offs/wo-1/cancel') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ path: pathname, body })
      writeOffs = writeOffs.map((one) => ({ ...one, status: 'cancelled', cancelReason: body.reason }))
      return ok(route, writeOffs[0])
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing`)
  // The row's less used actions are under More.
  await page.getByRole('button', { name: 'More actions for INV-0001' }).click({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Write off INV-0001' }).click({ timeout: 15_000 })
  const panel = page.getByRole('region', { name: 'Write-offs for INV-0001' })

  // 남은 10,000보다 큰 금액과 이유 없는 대손은 멈춘다.
  await panel.getByLabel('Amount to write off').fill('10,001')
  await panel.getByLabel('Reason to write off').fill('Closed down')
  await panel.getByRole('button', { name: 'Write off', exact: true }).click()
  await expect(panel.getByRole('alert')).toHaveText('Write off whole won, more than 0 and at most 10,000.')
  await panel.getByLabel('Amount to write off').fill('4,000')
  await panel.getByLabel('Reason to write off').fill(' ')
  await panel.getByRole('button', { name: 'Write off', exact: true }).click()
  await expect(panel.getByRole('alert')).toHaveText('Say why the money will not be received.')
  expect(sent).toEqual([])

  await panel.getByLabel('Written off on').fill('2041-11-30')
  await panel.getByLabel('Reason to write off').fill(' Closed down ')
  await panel.getByRole('button', { name: 'Write off', exact: true }).click()
  const list = panel.getByRole('table', { name: 'Write-offs' })
  await expect(list.getByRole('row', { name: /WO-0001/ })).toContainText('Written off')
  await expect(page.getByRole('table', { name: 'Invoices' }).getByRole('row', { name: /INV-0001/ })).toContainText('6,000')
  expect(sent[0]).toEqual({ path: '/api/sales-write-offs', body: { invoiceId: 'inv-1', writtenOffOn: '2041-11-30', amount: 4000,
    reason: 'Closed down', requestId: expect.any(String) } })

  await panel.getByLabel('Reason to cancel WO-0001').fill('Paid after all')
  await panel.getByRole('button', { name: 'Cancel write-off' }).click()
  await expect(list.getByRole('row', { name: /WO-0001/ })).toContainText('Cancelled')
  expect(sent[1]).toEqual({ path: '/api/sales-write-offs/wo-1/cancel', body: { reason: 'Paid after all' } })
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
