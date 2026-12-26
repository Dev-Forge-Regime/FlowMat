import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * Rules, the Quality tab and count plans choose stock and LOTs by asking the server for what is typed, a page at a time, and never
 * read the whole list (docs/architecture/adr/ADR-103-list-paging.md).
 */
const projectId = 'prj-stock-choices'
const three = (index: number) => String(index).padStart(3, '0')
const item = (itemId: string, lotManageYn: string) => ({ itemId, projectId, itemCode: itemId.toUpperCase(), itemName: `Material ${itemId}`,
  itemType: 'material', resourceCategory: 'material', unitId: 'kg', itemStatus: 'active', lotManageYn, unitCost: null })
const items = [item('milk', 'Y'), item('bag', 'N')]
const stocks = Array.from({ length: 130 }, (_, index) => ({ inventoryId: `inv-${three(index)}`, projectId, itemId: 'milk', quantity: 10,
  availableQuantity: 10, location: `BIN-${three(index)}`, lotId: `lot-${three(index)}`, lotNo: `L${three(index)}`,
  inventoryStatus: 'available', deletedYn: 'N' }))
// Newest first, as the server gives them.
const lots = stocks.map((stock) => ({ lotId: stock.lotId, projectId, itemId: 'milk', lotNo: stock.lotNo, serialNo: null,
  lotStatus: stock.lotNo === 'L007' ? 'closed' : 'available', expiryDate: null, quantityOnHand: 10, quantityReserved: 0 })).reverse()
const rule = (ruleId: string, targetId: string) => ({ ruleId, projectId, targetType: 'inventory', targetId, ruleName: `Rule ${ruleId}`,
  ruleDesc: null, conditionType: 'always', conditionExpression: 'always', actionType: 'validate', actionConfig: '{}', priority: 0, enabledYn: 'Y' })

/** Answers the project; returns the addresses read and the bodies written. */
async function mockProject(page: Page, { rules = [], defects = [] }: { rules?: unknown[]; defects?: unknown[] }) {
  const reads: string[] = []
  const writes: { pathname: string; body: Record<string, unknown> }[] = []
  const stockReads = { now: 0, most: 0 }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const asked = new URL(request.url())
    if (request.method() !== 'GET') {
      writes.push({ pathname, body: request.postDataJSON() as Record<string, unknown> })
      return ok(route, pathname === '/api/inventory-count-plans' ? { planId: 'plan-1', projectId, blind: true, status: 'open', note: '',
        createdBy: 'demo-owner', createdAt: '2026-12-01T00:00:00Z', submittedBy: null, submittedAt: null, countId: null, lines: [] } : {})
    }
    reads.push(asked.pathname + asked.search)
    if (pathname === '/api/project-members') return ok(route, [{ projectMemberId: 'pm', projectId, userId: 'demo-owner', projectRole: 'owner', memberStatus: 'active' }])
    if (pathname === '/api/items') return ok(route, items)
    if (pathname === '/api/flow-rules') return ok(route, rules)
    if (pathname === '/api/defects') return ok(route, defects)
    if (pathname === '/api/lots') return ok(route, lots)
    if (asked.pathname.startsWith('/api/inventories/inv-')) {
      stockReads.most = Math.max(stockReads.most, ++stockReads.now)
      await new Promise((resolve) => setTimeout(resolve, 50))
      stockReads.now--
      if (asked.pathname.endsWith('inv-gone')) return route.fulfill({ status: 404, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: 'Inventory not found.' }) })
    }
    if (pathname === '/api/inventories') return ok(route, stocks)
    if (pathname === '/api/quality/summary') return ok(route, { inspections: 0, passed: 0, failed: 0, passRate: null, openDefects: 0,
      resolvedDefects: 0, defectsByType: [], failuresByCheck: [], byItem: [] })
    return ok(route, [])
  })
  await mockedLogin(page)
  // The whole list has its own address, without an item.
  const wholeLists = () => reads.filter((one) => /^\/api\/(inventories|lots)\?/.test(one) && !one.includes('itemId='))
  return { reads, writes, stockReads, wholeLists }
}

test('rules read only the stock they name, a few at a time, and a target is searched for', async ({ page }) => {
  const named = Array.from({ length: 12 }, (_, index) => rule(`r${index}`, `inv-${three(100 + index)}`))
  const { reads, writes, stockReads, wholeLists } = await mockProject(page, { rules: [...named, rule('twice', 'inv-100'), rule('lost', 'inv-gone')] })
  await page.goto(`/projects/${projectId}/rules`)
  const table = page.getByRole('table', { name: 'Flow Rules' })
  await expect(table.getByRole('row', { name: /Rule r11/ })).toContainText('MILK · Material milk @ BIN-111 · LOT L111')
  await expect(table.getByRole('row', { name: /Rule twice/ })).toContainText('BIN-100')
  await expect(table.getByRole('row', { name: /Rule lost/ })).toContainText('inv-gone')
  expect(reads.filter((one) => one.startsWith('/api/inventories/inv-'))).toHaveLength(13)
  expect(stockReads.most).toBeLessThanOrEqual(5)

  await page.getByLabel('Name *').fill('Keep the last bin')
  await page.getByLabel('Target type').selectOption('inventory')
  const target = page.getByLabel('Target *')
  await expect(target.getByRole('option')).toHaveCount(101)
  await page.getByLabel('Search stock to choose').fill('BIN-129')
  await target.selectOption({ label: 'MILK · Material milk @ BIN-129 · LOT L129' })
  // The choice stays when something else is looked for.
  await page.getByLabel('Search stock to choose').fill('BIN-001')
  await expect(target.getByRole('option', { name: /BIN-001/ })).toHaveCount(1)
  await expect(target).toHaveValue('inv-129')
  await page.getByLabel('Condition').selectOption('always')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0].body).toMatchObject({ targetType: 'inventory', targetId: 'inv-129' })

  // Editing shows the stock a rule names although no page holds it.
  await table.getByRole('row', { name: /Rule r11/ }).getByRole('button', { name: 'Edit' }).click()
  await expect(target).toHaveValue('inv-111')
  expect(wholeLists()).toEqual([])
})

test('an inspection finds its LOT by typing and keeps it; a defect reads only its own item\'s stock', async ({ page }) => {
  const defect = { defectLogId: 'd1', projectId, inspectionId: null, productionRunId: null, runNumber: null, itemId: 'milk', itemCode: 'MILK',
    itemName: 'Material milk', lotId: 'lot-003', lotNo: 'L003', defectType: 'Crack', quantity: 1, unit: 'kg', severity: 'minor', reason: null,
    resolved: false, actionTaken: null, loggedBy: 'demo-owner', loggedAt: '2026-12-01T00:00:00Z', resolvedBy: null, resolvedAt: null }
  const { reads, writes, wholeLists } = await mockProject(page, { defects: [defect] })
  await page.goto(`/projects/${projectId}/inventory?tab=quality`)
  await page.getByRole('button', { name: 'Record inspection', exact: true }).click()
  const form = page.getByRole('form', { name: 'Record inspection' })
  const target = form.getByLabel('What was inspected')
  // Nothing is chosen for the inspector among LOTs that are not all shown.
  await expect(target).toHaveValue('')
  await expect(form).toContainText('The newest 100 are shown; there are more.')
  await form.getByLabel('Search LOTs and items').fill('L007')
  await expect(form).toContainText('No LOT or item matches.')
  await form.getByLabel('Search LOTs and items').fill('L003')
  await target.selectOption({ label: 'LOT L003 · MILK · Material milk' })
  await form.getByLabel('Search LOTs and items').fill('bag')
  await expect(target.getByRole('option')).toHaveText(['Choose...', 'LOT L003 · MILK · Material milk', 'BAG · Material bag'])
  await expect(target).toHaveValue('lot:lot-003')
  await form.getByLabel('Check *').fill('Visual')
  await form.getByLabel('Result *').selectOption('pass')
  await form.getByRole('button', { name: 'Save inspection' }).click()
  await expect(form).toHaveCount(0)
  expect(writes[0].body).toMatchObject({ lotId: 'lot-003', itemId: null, inspectionType: 'Visual', result: 'pass' })

  expect(reads.filter((one) => one.startsWith('/api/inventories'))).toEqual([])
  await page.getByRole('listitem', { name: 'Defect Crack' }).getByRole('button', { name: 'Resolve' }).click()
  await expect(page.getByLabel('Scrap from stock (optional)').getByRole('option')).toHaveText(['Nothing to scrap', 'BIN-003 · LOT L003 · 10 on hand'])
  expect(reads.filter((one) => one.startsWith('/api/inventories'))).toEqual([`/api/inventories?projectId=${projectId}&itemId=milk`])
  expect(wholeLists()).toEqual([])
})

test('a form saved with a search that finds nothing can be opened again', async ({ page }) => {
  const { writes } = await mockProject(page, {})
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/projects/${projectId}/inventory?tab=quality`)
  const kinds = [
    { open: 'Record inspection', target: 'What was inspected', save: 'Save inspection' },
    { open: 'Log defect', target: 'Where was it found', save: 'Save defect' },
  ]
  for (const kind of kinds) {
    await page.getByRole('button', { name: kind.open, exact: true }).click()
    const form = page.getByRole('form', { name: kind.open })
    await expect(form.getByLabel('Search LOTs and items')).toHaveValue('')
    await form.getByLabel('Search LOTs and items').fill('L003')
    await form.getByLabel(kind.target).selectOption('lot:lot-003')
    await form.getByLabel('Search LOTs and items').fill('zzz')
    await expect(form).toContainText('No LOT or item matches.')
    if (kind.open === 'Record inspection') {
      // The four boxes of a measurement stand side by side inside the form on a phone.
      const boxes = await Promise.all(['Measured', 'Min', 'Max', 'Unit'].map(async (name) => (await form.getByLabel(name, { exact: true }).boundingBox())!))
      boxes.slice(1).forEach((box, index) => expect(box.x).toBeGreaterThanOrEqual(boxes[index].x + boxes[index].width))
      expect(boxes[3].x + boxes[3].width).toBeLessThanOrEqual(390)
      await form.getByLabel('Check *').fill('Visual')
      await form.getByLabel('Result *').selectOption('pass')
    } else {
      await form.getByLabel('Defect *').fill('Crack')
      await form.getByLabel('Quantity *').fill('1')
    }
    await form.getByRole('button', { name: kind.save }).click()
    await expect(form).toHaveCount(0)
    for (const { open } of kinds) await expect(page.getByRole('button', { name: open, exact: true })).toBeEnabled()
  }
  expect(writes.map((one) => one.body.lotId)).toEqual(['lot-003', 'lot-003'])
})

test('a count plan gathers stock over several searches', async ({ page }) => {
  const { writes, wholeLists } = await mockProject(page, {})
  await page.goto(`/projects/${projectId}/inventory?tab=count-plans`)
  const panel = page.getByRole('region', { name: 'Count plans', exact: true })
  await expect(panel).toContainText('The oldest 100 are shown; there are more.')
  await panel.getByLabel(/BIN-002 · LOT L002/).check()
  await panel.getByLabel('Search stock to count').fill('L129')
  // Enter in the search box searches; it does not start the plan.
  await panel.getByLabel('Search stock to count').press('Enter')
  await panel.getByLabel(/BIN-129 · LOT L129/).check()
  await expect(panel).toContainText('Also chosen, not in the list above: 1')
  await expect(panel.getByLabel(/BIN-002/)).toBeChecked()
  await panel.getByLabel('Search stock to count').fill('nowhere')
  await expect(panel).toContainText('No stock records match.')
  await panel.getByLabel('Search stock to count').fill('')
  await panel.getByRole('button', { name: 'Show more' }).click()
  await expect(panel.getByLabel(/BIN-129/)).toBeChecked()
  expect(writes).toEqual([])
  await panel.getByRole('button', { name: 'Start plan (2)' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0].body.inventoryIds).toEqual(['inv-002', 'inv-129'])
  expect(wholeLists()).toEqual([])
})
