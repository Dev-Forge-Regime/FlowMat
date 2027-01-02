import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Sales and purchases by partner and item (ADR-121): the choices are asked of the server and kept in the address, a row opens its
// documents, and the table is saved as CSV. Self-made fixtures.
test('trade status: who bought what, beside the month before', async ({ page }) => {
  const projectId = 'prj-status'
  const asked: string[] = []
  const row = { partnerId: 'bakery', partnerName: 'Bakery', itemId: null, itemCode: null, itemName: null, unitCode: null, quantity: null,
    supplyAmount: 9000, earlierQuantity: null, earlierSupplyAmount: 10000 }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const url = new URL(route.request().url())
    if (await answerAuth(route, url.pathname)) return
    if (url.pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (url.pathname === '/api/trade-status/documents') {
      asked.push(url.searchParams.toString())
      return ok(route, { more: false, documents: [
        { kind: 'credit', invoiceId: 'i1', number: 'CN-0001', issueDate: '2041-03-09', partnerName: 'Bakery', quantity: -1, supplyAmount: -1000 },
        { kind: 'invoice', invoiceId: 'i1', number: 'INV-0001', issueDate: '2041-03-02', partnerName: 'Bakery', quantity: 10, supplyAmount: 10000 }] })
    }
    if (url.pathname === '/api/trade-status') {
      asked.push(url.searchParams.toString())
      const item = { ...row, partnerId: null, partnerName: null, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
        quantity: 9, earlierQuantity: 10 }
      return ok(route, { from: '2041-03-01', to: '2041-03-31', earlierFrom: '2041-02-01', earlierTo: '2041-02-28', supplyAmount: 9000,
        earlierSupplyAmount: 10000, rows: [url.searchParams.get('by') === 'item' ? item : row] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/status?from=2041-03-01&to=2041-03-31`)
  const table = page.getByRole('table', { name: 'Sales and purchases' })
  await expect(table.getByRole('row', { name: /^Bakery/ })).toContainText('-10.0%', { timeout: 15_000 })
  await expect(page.getByText('Compared with 2041-02-01 ~ 2041-02-28.')).toBeVisible()
  await expect(table).not.toContainText('Quantity')
  expect(asked[0]).toBe(`projectId=${projectId}&side=sales&from=2041-03-01&to=2041-03-31&by=partner&beside=before`)

  await page.getByLabel('Grouped by').selectOption('item')
  await expect(table.getByRole('row', { name: /BREAD · Bread/ })).toContainText('9 ea')
  await expect(page).toHaveURL(/by=item/)
  await table.getByRole('button', { name: 'Documents of BREAD' }).click()
  const documents = page.getByRole('table', { name: 'Documents of BREAD' })
  await expect(documents.getByRole('row', { name: /CN-0001 · Credit note/ })).toContainText('-1,000')
  await expect(documents.getByRole('link', { name: 'INV-0001' })).toHaveAttribute('href', `/projects/${projectId}/billing?q=INV-0001`)
  expect(asked.at(-1)).toBe(`projectId=${projectId}&side=sales&from=2041-03-01&to=2041-03-31&itemId=bread&unitCode=ea`)

  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()])
  expect(file.suggestedFilename()).toBe('sales-by-item-2041-03-01-2041-03-31.csv')

  await page.getByRole('combobox', { name: 'Show' }).selectOption('purchase')
  await expect.poll(() => asked.at(-1)).toContain('side=purchase')
  await expectAccessible(page)
  await page.setViewportSize({ width: 390, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
