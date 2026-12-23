import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { workbook } from './support/xlsx'

// .xlsx on the CSV import screens (ADR-091): the chosen sheet is read in the browser and sent as the same rows a CSV gives.
const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

test('items from a workbook: choose a sheet, title row under a heading, refused files, then CSV as before', async ({ page }) => {
  const projectId = 'prj-xlsx'
  const sent: { dryRun: boolean; rows: unknown[] }[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/items/import') {
      const body = request.postDataJSON() as { dryRun: boolean; rows: { itemCode: string }[] }
      sent.push(body)
      return ok(route, { dryRun: body.dryRun, applied: !body.dryRun, created: body.rows.length, updated: 0, unchanged: 0,
        errors: 0, skipped: 0, rows: body.rows.map((row, index) => ({ row: index + 1, itemCode: row.itemCode, action: 'create', message: null })) })
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 400, body: 'Unexpected write' })
    if (pathname === '/api/projects') return ok(route, [{ projectId, projectName: 'Workbooks', ownerId: 'demo-owner' }])
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Workbooks', ownerId: 'demo-owner' })
    if (pathname === '/api/material-requirements') return ok(route, { projectId, orders: 0, lines: [], problems: [] })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=items`)
  const panel = page.getByRole('region', { name: 'Items spreadsheet', exact: true })
  const input = panel.getByLabel('Import items file')

  const book = workbook([
    { name: '설정', hidden: true, rows: [['x']] },
    { name: '품목', rows: [['품목 목록'], ['item_code', 'item_name'], ['00123', 'Oats, "rolled"']] },
    { name: 'More', rows: [['item_code', 'item_name'], ['RYE', 'Rye']] },
  ])
  await input.setInputFiles({ name: 'items.xlsx', mimeType: type, buffer: Buffer.from(book) })
  const check = panel.getByLabel('Import check', { exact: true })
  await expect(check).toContainText('1 to add')
  await expect(check).toContainText('items.xlsx · 품목')
  await expect(panel.getByRole('status').filter({ hasText: 'title row' })).toContainText('1 rows down')
  await expect(panel).toContainText('Zeros in front of a number cell are not in the file')
  expect(sent[0]).toMatchObject({ dryRun: true, rows: [{ itemCode: '00123', itemName: 'Oats, "rolled"' }] })
  const sheet = panel.getByRole('combobox', { name: 'Sheet' })
  await expect(sheet.locator('option')).toHaveText(['설정 (hidden)', '품목', 'More'])

  await sheet.selectOption({ label: 'More' })
  await expect(check).toContainText('items.xlsx · More')
  expect(sent[1]).toMatchObject({ dryRun: true, rows: [{ itemCode: 'RYE', itemName: 'Rye' }] })
  await check.getByRole('button', { name: 'Save 1 change', exact: true }).click()
  await expect(panel).toContainText('Saved: 1 added')
  expect(sent[2]).toMatchObject({ dryRun: false, rows: [{ itemCode: 'RYE' }] })

  // The old binary format and a web page under an .xls name are turned away with what to do; nothing is sent.
  await input.setInputFiles({ name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]) })
  await expect(panel.getByRole('alert')).toContainText('save it as .xlsx')
  await expect(check).toHaveCount(0)
  await input.setInputFiles({ name: 'bank.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('<html><table></table></html>') })
  await expect(panel.getByRole('alert')).toContainText('is a web page')
  expect(sent).toHaveLength(3)

  // A CSV as Korean Excel saves it (CP949): 0x8141 is a syllable beyond the basic set, 0xC0CC B8A7 is "이름".
  await input.setInputFiles({ name: 'cp949.csv', mimeType: 'text/csv', buffer: Buffer.concat([Buffer.from('item_code,item_name\nKR,'),
    Buffer.from([0x81, 0x41, 0xc0, 0xcc, 0xb8, 0xa7, 0x0a])]) })
  await expect(check).toContainText('cp949.csv')
  expect(sent[3]).toMatchObject({ dryRun: true, rows: [{ itemCode: 'KR', itemName: '갂이름' }] })
  // Bytes in no readable encoding are refused, not replaced; one message.
  await input.setInputFiles({ name: 'broken.csv', mimeType: 'text/csv', buffer: Buffer.concat([Buffer.from('item_code\n'),
    Buffer.from([0xff, 0xff])]) })
  await expect(panel.getByRole('alert')).toContainText('cannot be read')
  await expect(check).toHaveCount(0)
  expect(sent).toHaveLength(4)

  // A CSV is read as before, and the workbook's choices are gone.
  await input.setInputFiles({ name: 'items.csv', mimeType: 'text/csv', buffer: Buffer.from('item_code,item_name\nOATS,Oats\n') })
  await expect(check).toContainText('items.csv')
  await expect(sheet).toHaveCount(0)
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(check).toHaveCount(0)
})
