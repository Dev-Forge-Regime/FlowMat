import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Prices by quantity and period (ADR-109): a line follows the list as its quantity changes, says which price it has, and a
// typed price stays. Self-made fixtures.
test('sales prices: a quote line follows the price for its quantity and a row is added', async ({ page }) => {
  const projectId = 'prj-tiers'
  const added: unknown[] = []
  const items = [{ itemId: 'bread', projectId, itemCode: 'BREAD', itemName: 'Bread', itemType: 'finished_good', resourceCategory: null,
    resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' }]
  const customer = { partnerId: 'bakery', projectId, partnerCode: null, partnerName: 'Bakery', customer: true, supplier: false,
    businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: null,
    creditLimit: null, note: null, active: true, version: 0 }
  const row = { tierId: 't1', partnerId: 'bakery', itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', minQuantity: 10,
    validFrom: '2000-01-01', validTo: null, unitPrice: 800, note: null, version: 0 }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners') return ok(route, [customer])
    if (pathname === '/api/items') return ok(route, items)
    if (pathname === '/api/sales-prices') return ok(route, [{ priceId: 'p1', partnerId: 'bakery', itemId: 'bread', itemCode: 'BREAD',
      itemName: 'Bread', unitPrice: 900, note: null, version: 0 }])
    if (pathname === '/api/sales-prices/tiers' && request.method() === 'POST') {
      added.push(request.postDataJSON())
      return ok(route, row)
    }
    if (pathname === '/api/sales-prices/tiers') return ok(route, [row])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  const form = page.getByRole('form', { name: 'New quote' })
  await form.getByRole('combobox', { name: 'Customer', exact: true }).selectOption('bakery')
  await form.getByLabel('Line 1 item').selectOption('bread')
  const price = form.getByLabel('Line 1 unit price')
  await expect(price).toHaveValue('900')
  await form.getByLabel('Line 1 quantity').fill('12')
  await expect(price).toHaveValue('800')
  await expect(form).toContainText('List price · from 10, 2000-01-01 to no end')
  await price.fill('750')
  await form.getByLabel('Line 1 quantity').fill('2')
  await expect(price).toHaveValue('750')
  await expect(form).toContainText('List says 900')

  await page.getByText('Customer prices', { exact: true }).click()
  await page.getByLabel('Price list customer').selectOption('bakery')
  await page.getByLabel('Item of the new period price').selectOption('bread')
  await page.getByLabel('Starting quantity of the new price').fill('100')
  await page.getByRole('button', { name: 'Add period price' }).click()
  await expect(page.getByText('Give the first day.')).toBeVisible()
  await page.getByLabel('First day of the new price').fill('2041-03-01')
  await page.getByLabel('Price of the new price').fill('700')
  await page.getByRole('button', { name: 'Add period price' }).click()
  await expect.poll(() => added).toEqual([{ projectId, partnerId: 'bakery', itemId: 'bread', minQuantity: 100,
    validFrom: '2041-03-01', validTo: null, unitPrice: 700, note: null }])
})
