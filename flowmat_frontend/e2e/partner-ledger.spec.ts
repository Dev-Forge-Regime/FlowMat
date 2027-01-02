import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// A partner's ledger (ADR-099), with made-up rows: the period is asked for, a balance below zero says what it is, a
// cancellation is told in words, today's figures are apart from the period's, and the file keeps formulas as text.
test('partner ledger: choose a partner and a period, print and download the statement', async ({ page }) => {
  const projectId = 'prj-ledger'
  const asked: URLSearchParams[] = []
  const entry = (n: number) => ({ date: '2041-09-02', kind: 'invoice', number: `INV-${String(n).padStart(4, '0')}`,
    relatedNumber: null, cancellation: false, cancelled: false, increase: 10, decrease: 0, balance: 100 + n * 10 })
  const entries = [
    ...Array.from({ length: 500 }, (_, at) => entry(at + 1)),
    { date: '2041-09-03', kind: 'payment', number: 'RCV-0001', relatedNumber: null, cancellation: false, cancelled: true,
      increase: 0, decrease: 5200, balance: -100 },
    { date: '2041-09-04', kind: 'payment', number: 'RCV-0001', relatedNumber: null, cancellation: true, cancelled: false,
      increase: 5200, decrease: 0, balance: 5100 },
    { date: '2041-09-05', kind: 'payment', number: 'RCV-0002', relatedNumber: null, cancellation: false, cancelled: false,
      increase: 0, decrease: 5300, balance: -200 },
  ]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') {
      return ok(route, [{ partnerId: 'bakery', projectId, partnerName: '=Bakery', customer: true, supplier: false, active: true,
        businessNumber: '220-81-62517', representative: 'Kim Example', address: '1 Example Road', version: 0 }])
    }
    if (pathname === `/api/billing-profiles/${projectId}`) {
      return ok(route, { projectId, companyName: 'Mill Works', businessNumber: '123-45-67891', representative: 'Lee Example',
        address: '2 Example Road' })
    }
    if (pathname === '/api/partner-ledger') {
      asked.push(searchParams)
      return ok(route, { partnerId: 'bakery', partnerName: '=Bakery', side: 'receivable', from: '2041-09-01',
        to: '2041-09-30', openingBalance: 100, entries, closingBalance: -200,
        current: { balance: 700, invoiceBalance: 900, unapplied: 200, unusedReturnCredit: 0 } })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/receivables`)
  await page.getByRole('link', { name: 'Partner ledger' }).click()
  await page.getByRole('combobox', { name: 'Partner' }).selectOption('bakery')
  // Typed by key, month, day and year one after another, the day is the one typed.
  await page.getByLabel('First day').click({ position: { x: 14, y: 10 } })
  await page.keyboard.type('09012041', { delay: 40 })
  await expect(page.getByLabel('First day')).toHaveValue('2041-09-01')
  await page.getByLabel('Last day').fill('2041-09-30')

  const table = page.getByRole('table', { name: 'Ledger entries' })
  await expect(table.getByRole('row')).toHaveCount(1 + 1 + 503 + 2)
  await expect(page.getByRole('heading', { name: 'Partner ledger: money owed to us' })).toBeVisible()
  await expect(page.getByLabel('Our company')).toContainText('Mill Works')
  await expect(page.getByLabel('Period and balances')).toContainText('200 (received ahead from the customer)')
  await expect(table).toContainText('Payment received (cancelled later)')
  await expect(table).toContainText('Cancellation: Payment received')
  // Today's figures are their own, and are not the period's closing balance.
  await expect(page.getByRole('region', { name: 'As of now' })).toContainText('700')
  const last = asked[asked.length - 1]
  expect([last.get('partnerId'), last.get('side'), last.get('from'), last.get('to')])
    .toEqual(['bakery', 'receivable', '2041-09-01', '2041-09-30'])

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download CSV' }).click()
  const file = await readFile(await (await download).path(), 'utf8')
  expect(file).toContain("'=Bakery")
  expect(file).toContain('Closing balance,,,,,-200')

  // On paper: the statement and its confirmation, without the choices or today's figures.
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden()
  await expect(page.getByRole('region', { name: 'As of now' })).toBeHidden()
  await expect(page.getByRole('region', { name: 'Balance confirmation' })).toBeVisible()
  await expect(table).toBeVisible()
  await expectAccessible(page)
})
