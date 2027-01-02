import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Customer prices, item codes and usual suppliers from a sheet (ADR-127), with made-up rows: the file is looked at first, what was
// looked at is saved with the version it had, and what cannot be saved is told.
const projectId = 'prj-sheets'
type Sent = { path: string; body: { dryRun: boolean; rows: Record<string, unknown>[] } }

async function answer(page: Page, sent: Sent[]) {
  const item = (itemId: string, itemCode: string) => ({ itemId, projectId, itemCode, itemName: `${itemId} name`, itemType: 'finished_good',
    resourceCategory: null, resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/items') return ok(route, [item('bread', 'BR-1'), item('cake', 'CK-1')])
    if (pathname === '/api/partners') {
      return ok(route, [{ partnerId: 'shop', projectId, partnerName: '=Shop', partnerCode: 'C-1', customer: true, supplier: true, active: true, version: 0 }])
    }
    if (pathname === '/api/sales-prices') {
      const price = (itemId: string, itemCode: string) => ({ priceId: itemId, projectId, partnerId: 'shop', itemId, itemCode, itemName: `${itemId} name`, unitCode: 'ea',
        unitPrice: 1000.5, note: null, version: 4 })
      return ok(route, [price('bread', 'BR-1'), price('deleted', 'GONE')])
    }
    if (pathname === '/api/supplier-items') {
      return ok(route, [{ supplierItemId: 's1', projectId, itemId: 'bread', itemCode: 'BR-1', supplierId: 'shop', supplierName: '=Shop', supplierActive: true,
        supplierItemCode: 'M-7', unitPrice: 300, version: 0, updatedBy: 'u', updatedAt: '2041-01-01T00:00:00Z' }])
    }
    if (pathname.endsWith('/sheet')) {
      const body = request.postDataJSON() as Sent['body']
      sent.push({ path: pathname, body })
      const rows = body.rows.map((row, at) => {
        const told = { line: row.line, partnerName: '=Shop', itemCode: row.itemCode, itemName: 'name', version: at === 0 ? 4 : null, message: null as string | null,
          outcome: at === 0 ? 'changed' : 'added', changes: [{ field: 'unitPrice', now: at === 0 ? '1000.5' : null, next: '1200' }] }
        if (row.itemCode === 'NO-1') return { ...told, outcome: 'refused', changes: [], message: 'No item has the code NO-1.' }
        if (!body.dryRun && at === 0) return { ...told, outcome: 'refused', message: 'It was changed after the sheet was looked at; look again.' }
        return told
      })
      const count = (outcome: string) => rows.filter((row) => row.outcome === outcome).length
      return ok(route, { dryRun: body.dryRun, added: count('added'), changed: count('changed'), same: 0, refused: count('refused'), rows })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
}

test('customer prices: look at a sheet of 200 rows, save it, and export what is there', async ({ page }) => {
  const sent: Sent[] = []
  await answer(page, sent)
  await page.goto(`/projects/${projectId}/sales`)
  await page.getByText('Customer prices', { exact: true }).click()
  const sheet = page.getByRole('region', { name: 'Customer prices spreadsheet' })
  await expect(sheet).toContainText('A blank cell leaves the value as it is')
  const lines = ['고객명,품번,단가,규격', 'Shop,BR-1,"1,200",L', ...Array.from({ length: 198 }, (_, at) => `Shop,CK-${at},1200,`), 'Shop,NO-1,5,']
  await sheet.getByLabel('Import file: Customer prices spreadsheet').setInputFiles({ name: 'prices.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) })
  const table = sheet.getByRole('table', { name: 'Lines of the sheet' })
  await expect(table.getByRole('row')).toHaveCount(201)
  await expect(table.getByRole('row').nth(1)).toContainText('No item has the code NO-1.')
  await expect(table.getByRole('row').nth(2)).toContainText('Unit price: 1,000.5 → 1,200')
  await expect(sheet).toContainText('198 new, 1 to change, 0 the same, 1 cannot be saved.')
  await expect(sheet).toContainText('ignored columns: 규격')
  await expectAccessible(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addStyleTag({ content: '* { letter-spacing: 2px !important }' })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1280, height: 800 })

  await sheet.getByRole('button', { name: 'Save 199 changes' }).click()
  await expect(sheet).toContainText('198 added, 0 changed, 0 already so, 1 not saved.')
  await expect(table.getByRole('row').nth(1)).toContainText('changed after the sheet was looked at')
  // Only what was looked at and does something, each with its line and the version it had.
  expect(sent[1].body.dryRun).toBe(false)
  expect(sent[1].body.rows).toHaveLength(199)
  expect(sent[1].body.rows[0]).toEqual({ partnerName: 'Shop', itemCode: 'BR-1', unitPrice: '1,200', line: 2, version: 4 })
  await sheet.getByRole('button', { name: 'Look at the sheet again' }).click()
  await expect.poll(() => sent.length).toBe(3)
  expect(sent[2].body.dryRun).toBe(true)

  const download = page.waitForEvent('download')
  await sheet.getByRole('button', { name: 'Export CSV' }).click()
  const file = await readFile(await (await download).path(), 'utf8')
  expect(file.split('\r\n').slice(0, 3)).toEqual(['\uFEFF고객코드,고객명,품목코드,품목명,단가,메모', "C-1,'=Shop,BR-1,bread name,1000.5,", ''])
})

test('usual suppliers and customer codes have their own sheets, which fit a phone', async ({ page }) => {
  const sent: Sent[] = []
  await answer(page, sent)
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing`)
  const suppliers = page.getByRole('region', { name: 'Usual suppliers spreadsheet' })
  await expect(suppliers).toContainText('When the supplier changes, a blank code or price is left empty')
  const download = page.waitForEvent('download')
  await suppliers.getByRole('button', { name: 'Export CSV' }).click()
  expect(await readFile(await (await download).path(), 'utf8')).toContain("BR-1,bread name,C-1,'=Shop,M-7,300")
  await suppliers.getByLabel('Import file: Usual suppliers spreadsheet').setInputFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from('품번,단가\nBR-1,310') })
  await expect(suppliers.getByRole('button', { name: 'Save 1 changes' })).toBeVisible()
  expect(sent[0].path).toBe('/api/supplier-items/sheet')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addStyleTag({ content: '* { letter-spacing: 2px !important }' })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await page.goto(`/projects/${projectId}/sales`)
  await page.getByText('Customer item codes', { exact: true }).click()
  const codes = page.getByRole('region', { name: 'Customer item codes spreadsheet' })
  await codes.getByLabel('Import file: Customer item codes spreadsheet').setInputFiles({ name: 'c.csv', mimeType: 'text/csv', buffer: Buffer.from('고객,품번\nShop,BR-1') })
  await expect(codes.getByRole('alert')).toContainText('None of the columns holds a value to save.')
  expect(sent).toHaveLength(1)
})
