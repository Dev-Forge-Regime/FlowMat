import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Closing months (ADR-102), with made-up figures: what the months hold is shown before closing, a date in a closed month is
// told before sending, a cancel there cannot be used and says why, and reopening says everything that opens again.
test('month close: look, close, be told on a closed date, and reopen', async ({ page }) => {
  const projectId = 'prj-close'
  let closed: string | null = null
  const sent: { path: string; body: { throughMonth: string | null; reason: string | null } }[] = []
  const state = () => ({ closedThrough: closed, latestClosable: '2041-09', canManage: true,
    history: closed ? [{ action: 'close', closedThrough: closed, reason: null, actedBy: 'u', actedAt: '2041-10-05T00:00:00Z' }] : [] })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    const { searchParams } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/period-closes/preview') {
      return ok(route, { fromMonth: null, throughMonth: searchParams.get('throughMonth'), salesInvoices: { count: 2, total: 22000 },
        purchaseInvoices: { count: 1, total: 1100 }, customerPayments: { count: 0, total: 0 },
        supplierPayments: { count: 0, total: 0 }, unbilledReceipts: 3 })
    }
    if (pathname.startsWith('/api/period-closes')) {
      if (request.method() === 'POST') {
        const body = request.postDataJSON() as { throughMonth: string | null; reason: string | null }
        sent.push({ path: pathname, body })
        closed = body.throughMonth
      }
      return ok(route, state())
    }
    if (pathname === '/api/sales-invoices') {
      return ok(route, [{ invoiceId: 'i1', projectId, invoiceNumber: 'INV-0001', status: 'issued', taxType: 'taxable',
        issueDate: '2041-09-10', dueDate: '2041-09-10', partnerId: 'b', partnerName: 'Bakery', supplyAmount: 1000, taxAmount: 100,
        totalAmount: 1100, paidAmount: 0, creditedAmount: 0, writtenOffAmount: 0, balance: 1100, lines: [] }])
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing`)
  const panel = page.getByRole('region', { name: 'Month close' })
  await expect(panel).toContainText('No month is closed.')
  // A month that has not ended cannot be closed.
  await panel.getByLabel('Close through').fill('2041-10')
  await expect(panel).toContainText('Only a month that has ended can be closed.')
  await expect(panel.getByRole('button', { name: 'Review before closing' })).toBeDisabled()
  await panel.getByLabel('Close through').fill('2041-09')
  await panel.getByRole('button', { name: 'Review before closing' }).click()
  const holds = panel.getByRole('group', { name: 'What closing 2041-09 closes' })
  await expect(holds).toContainText('Every month up to 2041-09 closes.')
  await expect(holds).toContainText('Receipts with no invoice up to then: 3')
  await holds.getByRole('button', { name: 'Close through 2041-09' }).click()
  await expect(panel).toContainText('Closed through 2041-09.')

  // The invoice of the closed month has the reason where its cancel was.
  const invoices = page.getByRole('table', { name: 'Invoices' })
  await expect(invoices.getByRole('button', { name: 'Cancel invoice' })).toHaveCount(0)
  await expect(invoices).toContainText('Closed through 2041-09.')
  // The history says when in this screen's time, and who.
  await panel.getByText('Closing history').click()
  await expect(panel.getByRole('listitem')).toContainText(`${new Date('2041-10-05T00:00:00Z').toLocaleString('en-US', { timeZone: 'UTC' })} · u · `)

  // A date in a closed month is told before anything is sent.
  await page.getByRole('button', { name: 'New invoice' }).click()
  const form = page.getByRole('region', { name: 'New invoice' })
  await form.getByLabel('Issue date').fill('2041-09-30')
  await expect(form).toContainText('Closed through 2041-09; only the project owner can reopen it.')
  await form.getByLabel('Issue date').fill('2041-10-01')
  await expect(form).not.toContainText('Closed through')

  await panel.getByLabel('Stays closed through (empty opens all)').fill('2041-07')
  await panel.getByLabel('Reason to reopen').fill('Late bill')
  await panel.getByRole('button', { name: 'Reopen' }).click()
  await expect(page.getByRole('dialog')).toContainText('2041-08 to 2041-09 will all be open again.')
  await page.getByRole('dialog').getByRole('button', { name: 'Reopen' }).click()
  await expect(panel).toContainText('Closed through 2041-07.')
  expect(sent.map((one) => [one.path, one.body.throughMonth, one.body.reason])).toEqual([
    ['/api/period-closes', '2041-09', null], ['/api/period-closes/reopen', '2041-07', 'Late bill']])
})

// Someone who is not the owner sees which months are closed and is told who can change that.
test('month close: not the owner sees the month and no close button', async ({ page }) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/period-closes') {
      return ok(route, { closedThrough: '2041-08', latestClosable: '2041-09', canManage: false, history: [] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-close/billing')
  const panel = page.getByRole('region', { name: 'Month close' })
  await expect(panel).toContainText('Closed through 2041-08.')
  await expect(panel).toContainText('Only the project owner can close or reopen months.')
  await expect(panel.getByRole('button')).toHaveCount(0)
})

// A wide screen with closed and open rows in one list: the names stay readable and the rows stay low.
test('month close: a list with closed and open rows keeps its names on a wide screen', async ({ page }) => {
  const invoice = (n: number, issueDate: string) => ({ invoiceId: `i${n}`, invoiceNumber: `INV-000${n}`, status: 'issued',
    taxType: 'taxable', issueDate, dueDate: issueDate, partnerId: 'b', partnerName: '예시 제과 협동조합 남부지점',
    supplyAmount: 12345678, taxAmount: 1234567, totalAmount: 13580245, paidAmount: 0, balance: 13580245, lines: [] })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/period-closes') {
      return ok(route, { closedThrough: '2041-09', latestClosable: '2041-09', canManage: false, history: [] })
    }
    if (pathname === '/api/sales-invoices') return ok(route, [invoice(1, '2041-09-10'), invoice(2, '2041-10-02')])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/projects/prj-close/billing')
  const invoices = page.getByRole('table', { name: 'Invoices' })
  await expect(invoices.getByRole('button', { name: 'Cancel invoice' })).toHaveCount(1)
  for (const number of ['INV-0001', 'INV-0002']) {
    const row = invoices.getByRole('row', { name: new RegExp(number) })
    const name = (await row.getByRole('cell').nth(1).boundingBox())!
    expect(name.width).toBeGreaterThan(80)
    expect((await row.boundingBox())!.height).toBeLessThan(130)
  }
})
