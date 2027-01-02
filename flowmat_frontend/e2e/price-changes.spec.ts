import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Many prices at once (ADR-128), with made-up rows: chosen by item group, looked at, one left out and one typed by hand; what is
// saved are the new prices and never the percent.
test('prices: raise a group of 200, leave one out, type one, and read what was refused', async ({ page }) => {
  const projectId = 'prj-raise'
  type Body = { dryRun: boolean; from: string | null; rule: unknown; rows: Record<string, unknown>[] }
  const sent: Body[] = []
  const count = 202
  const group = (at: number) => at < 200 ? 'bread' : 'cake'
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/items') {
      return ok(route, Array.from({ length: count }, (_, at) => ({ itemId: `i${at}`, projectId, itemCode: `IT-${at}`, itemName: `name ${at}`, itemType: 'finished_good',
        resourceCategory: null, resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N',
        details: { itemGroup: group(at), spec: null, barcode: null, sku: null, storageCondition: null, description: null } })))
    }
    if (pathname === '/api/partners') return ok(route, [{ partnerId: 'shop', projectId, partnerName: 'Shop', customer: true, supplier: false, active: true, version: 0 }])
    if (pathname === '/api/sales-prices/change') {
      const body = request.postDataJSON() as Body
      sent.push(body)
      const rows = body.rows.map((row, at) => {
        const told = { line: at + 1, partnerName: 'Shop', itemCode: 'x', itemName: 'x', version: 3, message: null as string | null, outcome: 'changed',
          changes: [{ field: 'unitPrice', now: '1000', next: body.dryRun ? '1050' : String(row.unitPrice) }] }
        if (body.dryRun && at === 1) return { ...told, outcome: 'refused', changes: [], message: 'It has prices by quantity or period; change those one by one.' }
        if (body.dryRun && at === 2) return { ...told, outcome: 'same', changes: [] }
        if (!body.dryRun && at === 0) return { ...told, outcome: 'refused', message: 'It was changed after the sheet was looked at; look again.' }
        return told
      })
      const many = (outcome: string) => rows.filter((row) => row.outcome === outcome).length
      return ok(route, { dryRun: body.dryRun, added: 0, changed: many('changed'), same: many('same'), refused: many('refused'), rows })
    }
    if (pathname === '/api/sales-prices') {
      return ok(route, Array.from({ length: count }, (_, at) => ({ priceId: `p${at}`, projectId, partnerId: 'shop', itemId: `i${at}`, itemCode: `IT-${at}`, itemName: `name ${at}`,
        unitCode: 'ea', unitPrice: 1000, note: null, version: 3 })))
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByText('Change many prices').click()
  await expect(page.getByText('Quotes and orders already written keep their prices')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Look at 202 prices' })).toBeDisabled()
  await page.getByLabel('Item group').selectOption('bread')
  await page.getByLabel('How much').fill('5')
  await page.getByLabel('Round to').selectOption('10')
  await page.getByLabel('From day').fill('2000-01-01')
  await expect(page.getByRole('button', { name: 'Look at 200 prices' })).toBeDisabled()
  await page.getByLabel('From day').fill('2096-02-01')
  await expect(page.getByText('Each price goes up by 5%. The result is rounded to the nearest 10 won.')).toBeVisible()
  await expect(page.getByText('The new prices hold for order dates from 2096-02-01')).toBeVisible()
  await page.getByRole('button', { name: 'Look at 200 prices' }).click()

  const table = page.getByRole('table', { name: 'Prices that were looked at' })
  await expect(table.getByRole('row')).toHaveCount(201)
  await expect(table.getByRole('row').nth(2)).toContainText('prices by quantity or period')
  await expect(table.getByRole('row').nth(3)).toContainText('The price stays the same.')
  await expect(table.getByRole('row').nth(1)).toContainText('+5%')
  await expectAccessible(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addStyleTag({ content: '* { letter-spacing: 2px !important }' })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1280, height: 800 })

  await table.getByLabel('Change the price of Shop · IT-3 · name 3', { exact: true }).focus()
  await page.keyboard.press('Space')
  const typed = table.getByLabel('New price of Shop · IT-4 · name 4', { exact: true })
  await typed.fill('x')
  await expect(page.getByRole('button', { name: 'Change 197 prices' })).toBeDisabled()
  await typed.fill('1,111')
  await expect(table.getByRole('row').nth(5)).toContainText('+11.1%')
  await page.getByRole('button', { name: 'Change 197 prices' }).click()
  await expect(page.getByText('196 changed, 0 already so, 1 not changed.')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Prices not changed' })).toContainText('Shop · IT-0 · name 0: It was changed after')
  expect(sent[0]).toMatchObject({ dryRun: true, from: '2096-02-01', rule: { by: 'percent', value: '5', unit: '10', round: 'nearest' } })
  expect(sent[1]).toMatchObject({ dryRun: false, from: '2096-02-01', rule: null })
  expect(sent[1].rows).toHaveLength(197)
  expect(sent[1].rows.slice(0, 2)).toEqual([{ priceId: 'p0', version: 3, now: '1000', unitPrice: '1050' }, { priceId: 'p4', version: 3, now: '1000', unitPrice: '1,111' }])

  // Another choice takes what was looked at away: it was of the one before.
  await page.getByLabel('Direction').selectOption('lower')
  await expect(page.getByText('Each price goes down by 5%.')).toBeVisible()
  await expect(table).toHaveCount(0)
})
