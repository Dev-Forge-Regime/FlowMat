import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * Items a spreadsheet brings without a unit, against a mocked API (docs/domain/item-import.md I15): the check names them
 * and why it matters, a unit can be chosen there and is checked again before saving, and the ones already saved without
 * one can be brought together on the list.
 */
test('lines without a unit are named and can be given one before saving', async ({ page }) => {
  const projectId = 'prj-import-units'
  type Row = { itemCode: string; itemName: string; unitCode?: string }
  const item = (itemCode: string, itemName: string, unitId: string | null) => ({ itemId: itemCode, projectId, itemCode, itemName,
    itemType: 'generic', resourceCategory: 'material', unitId, itemStatus: 'active', lotManageYn: 'N' })
  const items = [item('SALT', 'Salt', null), item('WATER', 'Water', 'unit_kg')]
  const sent: { dryRun: boolean; rows: Row[]; skipRows?: number[] }[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'POST' && pathname === '/api/items/import') {
      const body = request.postDataJSON() as (typeof sent)[number]
      sent.push(body)
      const rows = body.rows.map((row, index) => ({ row: index + 1, itemCode: row.itemCode, message: null,
        action: body.skipRows?.includes(index + 1) ? 'skipped' : items.some((one) => one.itemCode === row.itemCode) ? 'unchanged' : 'create' }))
      const count = (action: string) => rows.filter((row) => row.action === action).length
      const answer = { dryRun: body.dryRun, applied: !body.dryRun, created: count('create'), updated: 0, unchanged: count('unchanged'),
        errors: 0, skipped: count('skipped'), rows }
      if (!body.dryRun) body.rows.forEach((row, index) => {
        if (rows[index].action === 'create') items.push(item(row.itemCode, row.itemName, row.unitCode ? `unit_${row.unitCode}` : null))
      })
      return ok(route, answer)
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 400, body: 'Unexpected write' })
    if (pathname === `/api/projects/${projectId}`) return ok(route, { projectId, projectName: 'Import units', ownerId: 'demo-owner' })
    if (pathname === '/api/items') return ok(route, items)
    if (pathname === '/api/units') return ok(route, [['kg', 'Kilogram', 'mass'], ['ea', 'Each', 'count']].map(([unitCode, unitName, unitType]) =>
      ({ unitId: `unit_${unitCode}`, unitCode, unitName, unitType, baseUnitCode: null, conversionRate: 1, activeYn: 'Y' })))
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/inventory?tab=items`)

  const panel = page.getByRole('region', { name: 'Items spreadsheet', exact: true })
  await panel.getByLabel('Import items file').setInputFiles({ name: 'items.csv', mimeType: 'text/csv', buffer: Buffer.from(
    'item_code,item_name,unit\nFLOUR,Flour,\nSUGAR,Sugar,\nBOX,Box,ea\nSALT,Salt,\nWATER,Water,\n') })
  const note = panel.getByRole('note', { name: 'Items without a unit' })
  // Salt is there already, but without a unit; water has one, so its blank cell keeps it.
  await expect(note).toContainText('3 line(s) have no unit.')
  await expect(panel.getByRole('combobox', { name: /^Unit for line/ })).toHaveCount(3)
  await expect(panel.getByRole('combobox', { name: 'Unit for line 4' })).toHaveCount(0)

  await panel.getByRole('combobox', { name: 'Unit for line 2' }).selectOption('kg')
  await expect(note).toContainText('2 line(s) have no unit.')
  // The choice stays where it was made, and can be changed.
  await expect(panel.getByRole('combobox', { name: 'Unit for line 2' })).toHaveValue('kg')
  await panel.getByRole('checkbox', { name: 'Import line 5' }).uncheck()
  await expect(note).toContainText('1 line(s) have no unit.')
  expect(sent.every((one) => one.dryRun)).toBe(true)

  // It is a warning, not a refusal: an item may be saved without one.
  await panel.getByRole('button', { name: 'Save 3 changes' }).click()
  await expect(panel.getByRole('status')).toContainText('3 added')
  expect(sent.at(-1)).toMatchObject({ dryRun: false, skipRows: [4] })
  expect(sent.at(-1)!.rows.map((row) => row.unitCode)).toEqual(['kg', '', 'ea', '', ''])

  // What has no unit now is found on the list, and editing it leads to the unit.
  await expect(page.getByText('2 item(s) have no unit', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Show them' }).click()
  const list = page.getByRole('table', { name: 'Item list' }).locator('tbody > tr')
  await expect(list).toHaveCount(2)
  await expect(list.first()).toContainText('Salt')
  await expect(list.last()).toContainText('Sugar')
})

test('all lines without a unit take the same one in one choice', async ({ page }) => {
  const sent: { dryRun: boolean; rows: { unitCode?: string }[] }[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'POST' && pathname === '/api/items/import') {
      const body = request.postDataJSON() as (typeof sent)[number]
      sent.push(body)
      return ok(route, { dryRun: true, applied: false, created: 2, updated: 0, unchanged: 0, errors: 0, skipped: 0,
        rows: body.rows.map((_, index) => ({ row: index + 1, itemCode: `C${index}`, action: 'create', message: null })) })
    }
    if (pathname === '/api/units') return ok(route, [{ unitId: 'unit_kg', unitCode: 'kg', unitName: 'Kilogram', unitType: 'mass',
      baseUnitCode: null, conversionRate: 1, activeYn: 'Y' }])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-import-units/inventory?tab=items')
  const panel = page.getByRole('region', { name: 'Items spreadsheet', exact: true })
  await panel.getByLabel('Import items file').setInputFiles({ name: 'items.csv', mimeType: 'text/csv',
    buffer: Buffer.from('item_code,item_name\nC0,Flour\nC1,Sugar\n') })
  await panel.getByRole('combobox', { name: 'Unit for all of them' }).selectOption('kg')
  await expect(panel.getByRole('note', { name: 'Items without a unit' })).toHaveCount(0)
  expect(sent.at(-1)).toMatchObject({ dryRun: true, rows: [{ unitCode: 'kg' }, { unitCode: 'kg' }] })
  await expect(panel.getByRole('button', { name: 'Save 2 changes' })).toBeEnabled()
})
