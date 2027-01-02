import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

const projectId = 'prj-month'
const shipment = (n: number, supplyAmount: number) => ({ shipmentId: `s${n}`, shipmentNumber: `SH-${String(n).padStart(4, '0')}`,
  orderNumber: `SO-${n}`, customerReference: null, shippedOn: '2041-09-10', lines: 1, supplyAmount })
const customer = (id: string, partnerName: string, supplyAmount: number, more = {}) => ({ partnerId: id, partnerName, taxType: 'taxable',
  supplyAmount, shipments: [shipment(supplyAmount, supplyAmount)], blocked: null, ...more })

// A month's invoices in one go (ADR-125), with made-up rows: looked at first, one left out by key, a lost answer sent again under
// the same id, and what was not issued said with its reason.
test('month end: look, leave one out, issue, and read what was skipped', async ({ page }) => {
  const sent: { issueDate: string; requestId: string; customers: { partnerId: string; taxType: string; shipmentIds: string[] }[] }[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') {
      return ok(route, ['a', 'b', 'c'].map((partnerId) => ({ partnerId, projectId, partnerName: partnerId, customer: true, supplier: false,
        active: true, businessNumber: partnerId === 'b' ? null : '220-81-62517', version: 0 })))
    }
    if (pathname === '/api/period-closes') return ok(route, { closedThrough: '2041-08', latestClosable: '2041-09', canManage: true, history: [] })
    if (pathname === '/api/sales-invoices/month-end' && request.method() === 'POST') {
      sent.push(request.postDataJSON() as (typeof sent)[number])
      if (sent.length === 1) return route.abort()
      return ok(route, { issued: 1, skipped: 1, rows: [
        { partnerId: 'a', outcome: 'issued', invoiceId: 'i1', invoiceNumber: 'INV-0007', totalAmount: 20, reason: null, message: null },
        { partnerId: 'b', outcome: 'skipped', invoiceId: null, invoiceNumber: null, totalAmount: null, reason: 'already_invoiced', message: 'x' }] })
    }
    if (pathname === '/api/sales-invoices/month-end') {
      expect(searchParams.get('month')).toBe('2041-09')
      return ok(route, { month: '2041-09', lastDay: '2041-09-30', companyKnown: true, earlierShipments: 2, earliestMonth: '2041-07', customers: [
        customer('a', 'A Bakery', 19), customer('b', 'B Cafe', 29), customer('c', 'C Deli', 1000),
        customer('d', 'D Free', 0, { blocked: 'nothing_to_charge' })] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/month-end?month=2041-09`)
  const table = page.getByRole('table', { name: 'Customers to invoice' })
  await expect(table.getByRole('row')).toHaveCount(1 + 4 + 1)
  await expect(page.getByText('2 shipments of earlier months are on no invoice')).toBeVisible()
  await expect(table.getByRole('row', { name: /D Free/ })).toContainText('Nothing to charge')
  await expect(table.getByRole('row', { name: /D Free/ }).getByRole('checkbox')).toHaveCount(0)
  await expect(table.getByRole('row', { name: /B Cafe/ })).toContainText('No business number')
  await expectAccessible(page)

  await table.getByRole('checkbox', { name: 'Invoice C Deli' }).focus()
  await page.keyboard.press('Space')
  await expect(table.getByRole('checkbox', { name: 'All customers' })).not.toBeChecked()
  await table.getByRole('combobox', { name: 'Tax type of B Cafe' }).selectOption('exempt')
  // 19 and 1 tax, 29 and none.
  await expect(table.getByRole('row').last()).toContainText('2 of 4 customers')
  await expect(table.getByRole('row').last()).toContainText('49')

  // A date in a closed month is told before anything is sent.
  await page.getByLabel('Issue date').fill('2041-08-31')
  await expect(page.getByRole('button', { name: 'Issue 2 invoices' })).toBeDisabled()
  await page.getByLabel('Issue date').fill('2041-09-30')

  const issue = async () => {
    await page.getByRole('button', { name: 'Issue 2 invoices' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('2 invoices dated 2041-09-30, 49 in all')
    await dialog.getByRole('button', { name: 'Issue invoices' }).click()
  }
  await issue()
  await expect(page.getByText('Sending again bills nobody twice.')).toBeVisible()
  await issue()
  const result = page.getByRole('region', { name: 'What was issued' })
  await expect(result).toContainText('1 invoices issued, 1 not issued.')
  await expect(result.getByRole('row', { name: /B Cafe/ })).toContainText('Somebody invoiced one of these shipments meanwhile')
  await expect(result.getByRole('link', { name: 'INV-0007' })).toHaveAttribute('href', `/projects/${projectId}/billing/invoices/i1`)
  expect(sent).toHaveLength(2)
  expect(sent[1].requestId).toBe(sent[0].requestId)
  expect(sent[1].customers).toEqual([{ partnerId: 'a', taxType: 'taxable', shipmentIds: ['s19'] },
    { partnerId: 'b', taxType: 'exempt', shipmentIds: ['s29'] }])

  // On a phone the page itself does not scroll sideways; the table does in its own box.
  await page.setViewportSize({ width: 390, height: 844 })
  // Once the menu has given way to the phone's, which is a moment after the resize.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('statements: 200 customers, one left out, each on a page of its own', async ({ page }) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname, searchParams } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partner-ledger/statements') {
      return ok(route, { from: searchParams.get('from'), to: searchParams.get('to'), nothing: 3,
        statements: Array.from({ length: 200 }, (_, at) => ({ partnerId: `p${at}`, partnerName: `Shop ${String(at).padStart(3, '0')}`,
          openingBalance: 100, closingBalance: 1200, entries: [{ date: '2041-09-30', kind: 'invoice', number: `INV-${at}`, relatedNumber: null,
            cancellation: false, cancelled: false, increase: 1100, decrease: 0, balance: 1200 }] })) })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/statements?from=2041-09-01&to=2041-09-30`)
  await expect(page.getByText('3 customers with nothing in the period')).toBeVisible()
  await expect(page.locator('.statement-sheet')).toHaveCount(200)
  await page.getByRole('checkbox', { name: 'Print Shop 001' }).uncheck()
  await expect(page.getByRole('button', { name: 'Print 199 statements' })).toBeEnabled()
  await expect(page.getByRole('article', { name: 'Statement of Shop 001' })).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  // Once the menu has given way to the phone's, which is a moment after the resize.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('table', { name: 'Statements to print' })).toBeHidden()
  const second = page.getByRole('article', { name: 'Statement of Shop 002' })
  await expect(second).toContainText('1,200')
  expect(await second.evaluate((sheet) => getComputedStyle(sheet).breakBefore)).toBe('page')
})
