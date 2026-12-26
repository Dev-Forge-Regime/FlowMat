import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { home } from './support/home'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ locale: 'en-US' })

/**
 * Starting with one's own data (ROADMAP next-work plan O-2) against a mocked API: "내 자료로 시작하기" makes a project that
 * opens the import guide, and items, an approved BOM and stock turn done in order through the imports that already exist.
 * Every API is intercepted; the guide itself only reads (items, BOMs, one ledger line).
 */
test('the import guide turns items, BOM and stock done in order in a new project', async ({ page }) => {
  const projectId = 'prj-own'
  const project = { projectId, projectName: 'My plant', projectStatus: 'active', ownerId: 'demo-owner', visibility: 'private',
    projectDesc: '' }
  const projects: typeof project[] = []
  type Item = { itemId: string; projectId: string; itemCode: string; itemName: string; itemType: string; resourceCategory: string;
    unitId: string; itemStatus: string; lotManageYn: string; unitCost: number | null }
  const items: Item[] = []
  const boms: Record<string, unknown>[] = []
  const stock: Record<string, unknown>[] = []
  const ledger: Record<string, unknown>[] = []
  const guideWrites: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    const method = request.method()
    if (await answerAuth(route, pathname)) return
    if (method !== 'GET' && page.url().endsWith('/start')) guideWrites.push(`${method} ${pathname}`)
    if (method === 'POST' && pathname === '/api/projects') {
      projects.push(project)
      return ok(route, project)
    }
    if (method === 'POST' && pathname === '/api/workflows') {
      return ok(route, { workflowId: 'wf-own', projectId, workflowName: 'My plant', workflowDesc: null, workflowType: 'main',
        workflowStatus: 'draft' })
    }
    if (method === 'POST' && pathname === '/api/items/import') {
      const body = request.postDataJSON() as { dryRun: boolean; rows: { itemCode: string; itemName: string }[] }
      if (!body.dryRun) {
        for (const row of body.rows) {
          items.push({ itemId: `itm-${row.itemCode}`, projectId, itemCode: row.itemCode, itemName: row.itemName, itemType: 'material',
            resourceCategory: 'material', unitId: 'unit_kg', itemStatus: 'active', lotManageYn: 'N', unitCost: null })
        }
      }
      return ok(route, { created: body.rows.length, updated: 0, unchanged: 0, errors: 0, applied: !body.dryRun,
        rows: body.rows.map((row, index) => ({ row: index, itemCode: row.itemCode, action: 'create', message: null })) })
    }
    if (method === 'POST' && pathname === '/api/boms') {
      const body = request.postDataJSON() as { targetItemId: string; bomName: string; baseQuantity: number; baseUnit: string }
      const bom = { bomId: 'bom-own', projectId, targetItemId: body.targetItemId, bomName: body.bomName, bomVersion: 1,
        baseQuantity: body.baseQuantity, baseUnit: body.baseUnit, bomStatus: 'draft', approvedBy: null, approvedAt: null, note: null,
        effectiveFrom: null, effectiveTo: null, lines: [] as Record<string, unknown>[] }
      boms.push(bom)
      return ok(route, bom)
    }
    if (method === 'POST' && pathname === '/api/boms/bom-own/lines/import') {
      const body = request.postDataJSON() as { dryRun: boolean; rows: { itemCode: string; quantity: string; unit: string }[] }
      if (!body.dryRun) {
        boms[0].lines = body.rows.map((row, index) => ({ bomLineId: `line-${index}`, bomId: 'bom-own', lineNo: index + 1,
          childItemId: `itm-${row.itemCode}`, quantity: Number(row.quantity), unit: row.unit, lineType: 'material', scrapRate: 0 }))
      }
      return ok(route, { dryRun: body.dryRun, applied: !body.dryRun, added: body.rows.length, removed: 0, errors: 0,
        rows: body.rows.map((row, index) => ({ row: index, itemCode: row.itemCode, action: 'add', message: null })) })
    }
    if (method === 'POST' && pathname === '/api/boms/bom-own/submit') {
      boms[0].bomStatus = 'pending_approval'
      return ok(route, boms[0])
    }
    if (method === 'POST' && pathname === '/api/boms/bom-own/approve') {
      boms[0].bomStatus = 'approved'
      return ok(route, boms[0])
    }
    if (method === 'POST' && pathname === '/api/inventories/import') {
      const body = request.postDataJSON() as { dryRun: boolean; rows: { itemCode: string; location: string; quantity: string }[] }
      if (!body.dryRun) {
        // The mock stands in for the inventory command: a receipt adds a record and its ledger line together.
        for (const row of body.rows) {
          stock.push({ inventoryId: `inv-${row.itemCode}`, projectId, itemId: `itm-${row.itemCode}`, lotId: null,
            quantity: Number(row.quantity), reservedQuantity: 0, availableQuantity: Number(row.quantity), location: row.location,
            inventoryStatus: 'available', minThreshold: null, maxThreshold: null, stockLevel: 'ok', version: 1, lastCheckedAt: null,
            lastCheckedBy: null })
          ledger.push({ inventoryTransactionId: `tx-${row.itemCode}`, inventoryId: `inv-${row.itemCode}`, transactionType: 'receipt',
            quantity: Number(row.quantity) })
        }
      }
      return ok(route, { created: body.rows.length, received: 0, newLots: 0, errors: 0, applied: !body.dryRun,
        rows: body.rows.map((row, index) => ({ row: index, itemCode: row.itemCode, action: 'create', message: null })) })
    }
    if (method !== 'GET') return route.fulfill({ status: 400, body: `Unexpected ${method} ${pathname}` })
    if (pathname === '/api/projects') return ok(route, projects)
    if (pathname === `/api/projects/${projectId}`) return ok(route, project)
    if (pathname === `/api/projects/${projectId}/edition`) {
      return ok(route, { projectId, erp: true, mes: true, flow: true, version: 0, updatedBy: null, updatedAt: null })
    }
    if (pathname === '/api/items') return ok(route, items)
    if (pathname === '/api/units') return ok(route, [{ unitId: 'unit_kg', unitCode: 'kg', unitName: 'kilogram', unitType: 'mass', activeYn: 'Y' }])
    if (pathname === '/api/boms') return ok(route, boms)
    if (pathname === '/api/boms/bom-own') return ok(route, boms[0])
    // What a submitted BOM's detail reads; the guide does not.
    if (pathname === '/api/boms/bom-own/buildable') {
      return ok(route, { bomId: 'bom-own', targetItemId: 'itm-JAM', targetUnit: 'kg', baseQuantity: 1, buildable: 0,
        limitingItemId: 'itm-FRUIT', lines: [{ childItemId: 'itm-FRUIT', itemUnit: 'kg', perBatch: 2, usable: 0, buildable: 0 }] })
    }
    if (pathname === '/api/boms/bom-own/scrap-performance') return ok(route, { bomId: 'bom-own', bomVersion: 1, runs: 0, lines: [] })
    if (pathname === '/api/boms/bom-own/requirements') {
      return ok(route, { bomId: 'bom-own', bomVersion: 1, targetItemId: 'itm-JAM', productionQuantity: 1, baseQuantity: 1, lines: [],
        materialCost: 0, costComplete: false, outputs: [] })
    }
    if (pathname === '/api/inventories') return ok(route, stock)
    if (pathname === '/api/inventory-transactions/search') return ok(route, { items: ledger, nextCursor: null })
    if (pathname === '/api/material-requirements') return ok(route, { projectId, orders: 0, lines: [], problems: [] })
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    return ok(route, [])
  })

  await mockedLogin(page)
  await page.goto('/?then=import#new-project')
  await page.getByPlaceholder(home.projectName).fill('My plant')
  await expect(page.getByText('Opens the guide for bringing in your items, BOMs and stock.')).toBeVisible()
  await page.getByRole('button', { name: home.create }).first().click()
  await expect(page).toHaveURL(/\/projects\/prj-own\/start$/, { timeout: 15_000 })

  const states = async (target: Page) => target.getByTestId('import-step-state').allTextContents()
  const progress = page.getByRole('status', { name: 'Import progress' })
  await expect(progress).toHaveText('0 of 3 done')
  expect(await states(page)).toEqual(['Now', 'Later', 'Later'])

  // 1. Items from a CSV, in the items spreadsheet the guide opens.
  await page.getByRole('link', { name: 'Open the items spreadsheet' }).click()
  await expect(page).toHaveURL(/\/projects\/prj-own\/inventory\?guide=import$/)
  const itemPanel = page.getByRole('region', { name: 'Items spreadsheet', exact: true })
  await itemPanel.getByLabel('Import items file').setInputFiles({ name: 'items.csv', mimeType: 'text/csv',
    buffer: Buffer.from('item_code,item_name,unit\nJAM,Jam,kg\nFRUIT,Fruit,kg\n') })
  await itemPanel.getByRole('button', { name: /^Save 2 changes$/ }).click()
  await expect(itemPanel.getByRole('status')).toContainText('Saved: 2 added')
  await page.getByRole('link', { name: 'Back to the import guide' }).click()
  await expect(progress).toHaveText('1 of 3 done')
  expect(await states(page)).toEqual(['Done', 'Now', 'Later'])

  // 2. A draft BOM, its materials from a CSV, then submit and approve.
  await page.getByRole('link', { name: 'Open BOMs' }).click()
  await expect(page).toHaveURL(/tab=boms&guide=import$/)
  await page.getByLabel('Product *').selectOption('itm-JAM')
  await page.getByLabel('Name *').fill('Jam')
  await page.getByRole('button', { name: 'Create draft' }).click()
  const materials = page.getByLabel('Materials from CSV', { exact: true })
  await materials.getByLabel('Import materials file').setInputFiles({ name: 'bom.csv', mimeType: 'text/csv',
    buffer: Buffer.from('item_code,quantity,unit\nFRUIT,2,kg\n') })
  await materials.getByRole('button', { name: 'Add 1 material', exact: true }).click()
  await expect(materials.getByRole('status')).toContainText('Added 1 material')
  await page.getByRole('button', { name: 'Submit for approval' }).click()
  // A draft or a BOM waiting for approval is not done yet.
  await page.getByRole('link', { name: 'Back to the import guide' }).click()
  await expect(progress).toHaveText('1 of 3 done')
  await page.getByRole('link', { name: 'Open BOMs' }).click()
  await page.getByRole('row', { name: /Jam/ }).first().click()
  await page.getByRole('button', { name: 'Approve' }).click()
  await expect.poll(() => boms[0].bomStatus).toBe('approved')
  await page.getByRole('link', { name: 'Back to the import guide' }).click()
  await expect(progress).toHaveText('2 of 3 done')
  expect(await states(page)).toEqual(['Done', 'Done', 'Now'])

  // 3. Stock through the existing spreadsheet receipt: the one inventory command, which writes the ledger.
  await page.getByRole('link', { name: 'Open stock' }).click()
  await expect(page).toHaveURL(/tab=stock&guide=import$/)
  const receipt = page.getByRole('group', { name: 'Receive stock from a spreadsheet', exact: true })
  await receipt.locator('summary').click()
  await receipt.getByLabel('Import stock file').setInputFiles({ name: 'stock.csv', mimeType: 'text/csv',
    buffer: Buffer.from('item_code,location,quantity\nFRUIT,RAW,40\n') })
  await receipt.getByRole('button', { name: 'Receive 1 line', exact: true }).click()
  await expect(receipt.getByRole('status')).toContainText('Received: 1 new record')
  await page.getByRole('link', { name: 'Back to the import guide' }).click()
  await expect(progress).toHaveText('All three are done.')
  expect(await states(page)).toEqual(['Done', 'Done', 'Done'])

  expect(guideWrites).toEqual([])
  expect(pageErrors).toEqual([])
})
