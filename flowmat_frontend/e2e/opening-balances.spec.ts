import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// What was owed before the company moved in (ADR-126), with made-up rows: a sheet of 200 lines is looked at, entered without its
// wrong line, and a wrong entry is cancelled.
test('opening balances: check a sheet, enter it, enter one by hand and cancel one', async ({ page }) => {
  const projectId = 'prj-opening'
  const sent: { side: string; asOf: string; dryRun: boolean; requestId: string | null; rows: Record<string, string>[] }[] = []
  const cancelled: string[] = []
  const blank = { partnerId: null, date: null, dueDate: null, reference: null, number: null, message: null }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === `/api/billing-profiles/${projectId}`) return ok(route, { projectId, companyName: 'Mill Works', businessNumber: '123-45-67891' })
    if (pathname === '/api/period-closes') return ok(route, { closedThrough: null, latestClosable: '2026-12', canManage: true, history: [] })
    if (pathname === '/api/partners') {
      return ok(route, [{ partnerId: 'bakery', projectId, partnerName: 'Bakery', partnerCode: 'C-1', businessNumber: null, customer: true,
        supplier: false, active: true, version: 0 }])
    }
    if (pathname === '/api/opening-balances' && request.method() === 'POST') {
      const body = request.postDataJSON() as (typeof sent)[number]
      sent.push(body)
      const rows = body.rows.map((row, at) => row.partnerName === 'Nobody'
        ? { ...blank, row: at + 1, outcome: 'refused', partnerName: 'Nobody', amount: null, message: 'No partner is called Nobody; add it in Partners first.' }
        : { ...blank, row: at + 1, outcome: 'entered', partnerName: 'Bakery', amount: 1000, date: body.asOf, dueDate: body.asOf,
          number: body.dryRun ? null : `OPR-${String(at + 1).padStart(4, '0')}` })
      const entered = rows.filter((row) => row.outcome === 'entered').length
      return ok(route, { dryRun: body.dryRun, entered, totalAmount: entered * 1000, refused: rows.length - entered, rows })
    }
    if (pathname === '/api/opening-balances') {
      return ok(route, [{ invoiceId: 'i1', number: 'OPR-0001', partnerId: 'bakery', partnerName: 'Bakery', date: '2026-11-30', dueDate: '2026-12-10',
        amount: 1000, balance: 400, reference: 'OLD-1', note: null, cancelled: cancelled.length > 0, cancelReason: null }])
    }
    if (pathname === '/api/sales-invoices/i1/cancel') {
      cancelled.push((request.postDataJSON() as { reason: string }).reason)
      return ok(route, {})
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/receivables`)
  await page.getByRole('link', { name: 'Opening balances' }).click()
  await page.getByLabel('Last day of the old books').fill('2026-12-31')
  const lines = ['거래처명,미수금,담당', ...Array.from({ length: 199 }, (_, at) => `Bakery,1000,${at}`), 'Nobody,5,x']
  await page.getByLabel('Opening balances file').setInputFiles({ name: 'old.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) })
  const table = page.getByRole('table', { name: 'Opening balance lines' })
  await expect(table.getByRole('row')).toHaveCount(201)
  // The line that needs a look is first, with its line in the file and why.
  await expect(table.getByRole('row').nth(1)).toContainText('201')
  await expect(table.getByRole('row').nth(1)).toContainText('Cannot be entered')
  await expect(table.getByRole('row').nth(1)).toContainText('No partner is called Nobody')
  await expect(page.getByText('199 to enter, 199,000 in all; 1 cannot be entered.')).toBeVisible()
  expect(sent.map((one) => [one.side, one.asOf, one.dryRun])).toEqual([['receivable', '2026-12-31', true]])
  await expectAccessible(page)
  await page.setViewportSize({ width: 390, height: 844 })
  // Once the menu has given way to the phone's, which is a moment after the resize.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1280, height: 800 })

  await page.getByRole('button', { name: 'Enter 199 balances, 199,000' }).click()
  await expect(page.getByText('199 entered, 199,000 in all; 1 not entered.')).toBeVisible()
  expect(sent[1].dryRun).toBe(false)
  expect(sent[1].requestId).toBeTruthy()

  // One by hand, with the keyboard alone.
  const form = page.getByRole('form', { name: 'Enter one balance' })
  await form.getByLabel('Customer').selectOption('bakery')
  await form.getByLabel('Balance').fill('70,000')
  await page.keyboard.press('Enter')
  await expect(form.getByRole('status')).toContainText('OPR-0001 entered: Bakery')
  expect(sent[2].rows).toEqual([{ partnerName: 'Bakery', amount: '70,000', date: '', dueDate: '', reference: '' }])

  const entered = page.getByRole('table', { name: 'Opening balances' })
  await entered.getByLabel('Reason to cancel OPR-0001').fill('Wrong amount')
  await entered.getByRole('button', { name: 'Cancel OPR-0001' }).click()
  await expect(entered).toContainText('Cancelled')
  expect(cancelled).toEqual(['Wrong amount'])
})
