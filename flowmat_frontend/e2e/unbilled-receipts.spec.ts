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
    unitPrice: supplyAmount == null ? null : supplyAmount / 3, supplyAmount, lotNo: null, receivedOn: '2041-09-02', returnedOnLine,
    replacementOnLine: 0, closedReason: null })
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

// A receipt no invoice will come for is closed with why, listed apart, and opened again (ADR-106).
test('payables: close a receipt with a reason and open it again', async ({ page }) => {
  let closed: string | null = null
  const sent: { path: string; reason?: string }[] = []
  const receipt = { receiptId: 'r1', purchaseOrderId: 'po', orderNumber: 'PO-0009', lineNo: 1, itemCode: 'SALT', itemName: 'Salt',
    unitCode: 'kg', quantity: 10, unitPrice: 100, supplyAmount: 1000, lotNo: null, receivedOn: '2041-09-02', returnedOnLine: 10,
    replacementOnLine: 10, closedReason: null }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/purchase-invoices/unbilled') {
      return ok(route, closed ? [] : [{ partnerId: 'mill', partnerName: 'Mill Co', receiptCount: 1, supplyAmount: 1000,
        unpricedCount: 0, oldestReceivedOn: '2041-09-02', receipts: [receipt] }])
    }
    if (pathname === '/api/purchase-invoices/unbilled/closed') {
      return ok(route, { nextCursor: null, rows: closed ? [{ receipt: { ...receipt, closedReason: closed }, supplierName: 'Mill Co',
        reason: closed, closedBy: 'u', closedAt: '2041-09-05T00:00:00Z' }] : [] })
    }
    if (request.method() === 'POST' && pathname.startsWith('/api/purchase-invoices/unbilled/r1/')) {
      const body = request.postDataJSON() as { reason?: string }
      sent.push({ path: pathname, reason: body.reason })
      closed = pathname.endsWith('/close') ? body.reason! : null
      return ok(route, { receiptId: 'r1', closed: closed !== null, reason: closed })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-close/billing/payables')
  const section = page.getByRole('region', { name: 'Received with no invoice' })
  await section.getByText('1 receipts').click()
  await expect(section).toContainText('10 kg of it to be replaced')
  await section.getByRole('button', { name: 'No invoice will come: PO-0009 SALT' }).click()
  await section.getByLabel('Why no invoice will come for PO-0009 SALT').fill('Billed with the replacement')
  await section.getByRole('button', { name: 'Close this receipt' }).click()
  await expect(section).toContainText('No receipt is waiting for an invoice.')
  await section.getByText('Closed receipts').click()
  await expect(section.getByRole('list', { name: 'Closed receipts' })).toContainText('Billed with the replacement')
  await section.getByRole('button', { name: 'Open again: PO-0009 SALT' }).click()
  await expect(section).toContainText('Mill Co')
  await expect(section).toContainText('No receipt is closed.')
  expect(sent).toEqual([{ path: '/api/purchase-invoices/unbilled/r1/close', reason: 'Billed with the replacement' },
    { path: '/api/purchase-invoices/unbilled/r1/reopen', reason: undefined }])
})

// Several receipts ticked and closed with one reason go in one request (ADR-106 decision 9).
test('payables: close several receipts together', async ({ page }) => {
  const sent: { receiptIds: string[]; reason: string; requestId: string }[] = []
  const asked: { requestId: string }[] = []
  let refused = false
  const receipt = (id: string) => ({ receiptId: id, purchaseOrderId: 'po', orderNumber: `PO-${id}`, lineNo: 1, itemCode: 'SALT',
    itemName: 'Salt', unitCode: 'kg', quantity: 1, unitPrice: 100, supplyAmount: 100, lotNo: null, receivedOn: '2041-09-02',
    returnedOnLine: 0, replacementOnLine: 0, closedReason: null })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/purchase-invoices/unbilled') {
      // Once refused, the receipt that turned out to be billed is not listed any more.
      const left = ['a', 'b', 'c'].filter((id) => !(refused && id === 'a') && !sent.some((one) => one.receiptIds.includes(id)))
      return ok(route, [{ partnerId: 'mill', partnerName: 'Mill Co', receiptCount: left.length, supplyAmount: left.length * 100,
        unpricedCount: 0, oldestReceivedOn: '2041-09-02', receipts: left.map(receipt) }])
    }
    if (pathname === '/api/purchase-invoices/unbilled/close') {
      const body = request.postDataJSON() as (typeof sent)[number]
      asked.push(body)
      if (!refused) {
        // The first time, one of them turns out to be billed meanwhile.
        refused = true
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
          message: 'PO-a SALT (2041-09-02) is on a purchase invoice already; nothing was closed.' }) })
      }
      sent.push(body)
      return ok(route, [])
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-many/billing/payables')
  const section = page.getByRole('region', { name: 'Received with no invoice' })
  await section.getByText('3 receipts').click()
  await section.getByLabel('Choose PO-a SALT 2041-09-02').check()
  await section.getByLabel('Choose PO-c SALT 2041-09-02').check()
  await section.getByLabel('Why no invoice will come for the chosen receipts').fill('Never billed')
  await section.getByRole('button', { name: 'Close the 2 chosen' }).click()
  // Refused: it says which one, the list is read again, and what else was ticked and written stays.
  await expect(section.getByRole('alert')).toContainText('PO-a SALT (2041-09-02) is on a purchase invoice already')
  await expect(section.getByLabel('Choose PO-c SALT 2041-09-02')).toBeChecked()
  await expect(section.getByLabel('Why no invoice will come for the chosen receipts')).toHaveValue('Never billed')
  await section.getByRole('button', { name: 'Close the 1 chosen' }).click()
  await expect(section.getByText('1 receipts')).toBeVisible()
  expect(sent).toHaveLength(1)
  expect([sent[0].receiptIds, sent[0].reason]).toEqual([['c'], 'Never billed'])
  // Another choice is another request.
  expect(asked[1].requestId).not.toBe(asked[0].requestId)
})

// The same receipts closed, opened again and closed with the same reason are two requests: with the first one's id again the
// server would answer it and close nothing. A lost answer sent again keeps its id.
test('payables: closing the same receipts again after reopening is a new request', async ({ page }) => {
  const asked: { receiptIds: string[]; requestId: string }[] = []
  const closed = new Set<string>()
  let lose = false
  const receipt = (id: string) => ({ receiptId: id, purchaseOrderId: 'po', orderNumber: `PO-${id}`, lineNo: 1, itemCode: 'SALT',
    itemName: 'Salt', unitCode: 'kg', quantity: 1, unitPrice: 100, supplyAmount: 100, lotNo: null, receivedOn: '2041-09-02',
    returnedOnLine: 0, replacementOnLine: 0, closedReason: null })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/purchase-invoices/unbilled') {
      const left = ['a', 'b', 'c'].filter((id) => !closed.has(id))
      return ok(route, [{ partnerId: 'mill', partnerName: 'Mill Co', receiptCount: left.length, supplyAmount: left.length * 100,
        unpricedCount: 0, oldestReceivedOn: '2041-09-02', receipts: left.map(receipt) }])
    }
    if (pathname === '/api/purchase-invoices/unbilled/closed') {
      return ok(route, { nextCursor: null, rows: [...closed].map((id) => ({ receipt: receipt(id), supplierName: 'Mill Co',
        reason: 'X', closedBy: 'u', closedAt: `2041-09-05T00:00:0${asked.length}Z` })) })
    }
    if (pathname === '/api/purchase-invoices/unbilled/close') {
      const body = request.postDataJSON() as (typeof asked)[number]
      asked.push(body)
      if (lose) {
        lose = false
        return route.fulfill({ status: 500, contentType: 'application/json',
          body: JSON.stringify({ success: false, data: null, message: 'Lost on the way.' }) })
      }
      body.receiptIds.forEach((id) => closed.add(id))
      return ok(route, [])
    }
    const opened = /unbilled\/(\w+)\/reopen$/.exec(pathname)
    if (opened) {
      closed.delete(opened[1])
      return ok(route, { receiptId: opened[1], closed: false, reason: null })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-again/billing/payables')
  const section = page.getByRole('region', { name: 'Received with no invoice' })
  await section.getByText('3 receipts').click()
  const closeBoth = async () => {
    await section.getByLabel('Choose PO-a SALT 2041-09-02').check()
    await section.getByLabel('Choose PO-c SALT 2041-09-02').check()
    await section.getByLabel('Why no invoice will come for the chosen receipts').fill('X')
    await section.getByRole('button', { name: 'Close the 2 chosen' }).click()
  }
  lose = true
  await closeBoth()
  await expect(section.getByRole('alert')).toContainText('Lost on the way.')
  await section.getByRole('button', { name: 'Close the 2 chosen' }).click()
  await expect(section.getByText('1 receipts')).toBeVisible()
  expect(asked[1].requestId).toBe(asked[0].requestId)

  await section.getByText('Closed receipts').click()
  await section.getByRole('button', { name: 'Open again: PO-a SALT' }).click()
  await section.getByRole('button', { name: 'Open again: PO-c SALT' }).click()
  await expect(section.getByText('3 receipts')).toBeVisible()
  await closeBoth()
  await expect(section.getByText('1 receipts')).toBeVisible()
  expect(asked).toHaveLength(3)
  expect(asked[2].requestId).not.toBe(asked[1].requestId)
})

// A past day is read and downloaded, not changed (ADR-101, as of a day).
test('payables: what was waiting at the end of a past day', async ({ page }) => {
  const asked: string[] = []
  const receipt = (id: string) => ({ receiptId: id, purchaseOrderId: 'po', orderNumber: `PO-${id}`, lineNo: 1, itemCode: 'SALT',
    itemName: 'Salt', unitCode: 'kg', quantity: 1, unitPrice: 100, supplyAmount: 100, lotNo: null, receivedOn: '2041-08-02',
    returnedOnLine: 0, replacementOnLine: 0, closedReason: null })
  const supplier = (ids: string[]) => [{ partnerId: 'mill', partnerName: 'Mill Co', receiptCount: ids.length,
    supplyAmount: ids.length * 100, unpricedCount: 0, oldestReceivedOn: '2041-08-02', receipts: ids.map(receipt) }]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/purchase-invoices/unbilled') return ok(route, supplier(url.searchParams.get('asOf') ? ['a', 'b'] : ['b']))
    if (pathname === '/api/purchase-invoices/unbilled/export') {
      asked.push(url.searchParams.get('asOf') ?? '')
      return route.fulfill({ status: 200, contentType: 'text/csv', body: 'supplier,order_number\nMill Co,PO-a\n' })
    }
    return ok(route, [])
  })
  // Every day the server was asked for, of the list and of what is owed.
  const readAsOf: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/api/purchase-invoices/unbilled' || url.pathname === '/api/payables') {
      readAsOf.push(`${url.pathname.split('/').pop()} ${url.searchParams.get('asOf') ?? 'now'}`)
    }
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-asof/billing/payables')
  const section = page.getByRole('region', { name: 'Received with no invoice' })
  await section.getByText('1 receipts').click()
  await expect(section.getByRole('button', { name: 'No invoice will come: PO-b SALT' })).toBeVisible()

  await section.getByLabel('Receipts waiting as of').fill('2025-08-31')
  await section.getByText('2 receipts').click()
  await expect(section.getByText('As it stood at the end of 2025-08-31.')).toBeVisible()
  await expect(section.getByRole('button', { name: /^No invoice will come: PO-/ })).toHaveCount(0)
  await expect(section.getByText('Closed receipts')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await section.getByRole('button', { name: 'Download CSV' }).click()
  expect((await download).suggestedFilename()).toBe('unbilled-receipts-2025-08-31.csv')
  expect(asked).toEqual(['2025-08-31'])

  await section.getByRole('button', { name: 'Show as of now' }).click()
  await expect(section.getByText('1 receipts')).toBeVisible()

  // Typed key by key, a year passes 2, 20 and 202 on its way: nothing is read for those.
  readAsOf.length = 0
  for (const field of [section.getByLabel('Receipts waiting as of'), page.getByLabel('As of', { exact: true })]) {
    await field.click({ position: { x: 14, y: 10 } })
    await field.pressSequentially('07312025')
    await expect(field).toHaveValue('2025-07-31')
  }
  await expect.poll(() => readAsOf.filter((one) => one.endsWith('2025-07-31')).length).toBe(2)
  expect(readAsOf.filter((one) => /\s0\d{3}-/.test(one))).toEqual([])
})
