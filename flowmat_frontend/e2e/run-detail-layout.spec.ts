import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * The run detail screen fits a wide window (S-2): its right column (record an item, finish the run, material cost) stays
 * inside the window instead of pushing the page wider. Mocked API only, in Korean as the demo is shown.
 */
const item = (itemId: string, itemCode: string, itemName: string) => ({ itemId, projectId: 'prj-e2e', itemCode, itemName,
  itemType: 'material', resourceCategory: 'material', unitId: 'unit_kg', itemStatus: 'active', lotManageYn: 'N', unitCost: 1200 })

const recorded = (id: string, itemId: string, direction: string, qty: number) => ({ productionRunItemId: id,
  productionRunId: 'run-wide', processId: null, processIoId: null, inventoryId: 'inv-1', itemId, direction, plannedQty: qty,
  actualQty: qty, unit: 'kg', quantitySource: 'manual', conversionRate: null, lotId: null, cancelled: false, cancelledBy: null,
  cancelledAt: null, cancelReason: null, productionRunCorrectionId: null, cancelledByCorrectionId: null, viaItemId: null })

async function mockRun(page: Page) {
  const run = { productionRunId: 'run-wide', projectId: 'prj-e2e', workflowId: null, workflowRevisionId: null,
    runNumber: 'RUN-20261219-0001', runType: 'actual', runStatus: 'running', targetItemId: 'bread', plannedOutputQty: 100,
    actualOutputQty: null, workOrderId: null, bomId: null, bomVersion: null }
  const items = [item('flour', 'RM-FLOUR-001', '강력분 밀가루 (제빵용, 20kg 포대)'), item('bread', 'FG-BREAD-001', '식빵 500g')]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/production-runs/run-wide') return ok(route, run)
    if (pathname === '/api/production-runs/run-wide/items') {
      return ok(route, [recorded('ri-1', 'flour', 'input', 42.5), recorded('ri-2', 'bread', 'output', 96)])
    }
    if (pathname === '/api/items') return ok(route, items)
    if (pathname === '/api/inventories') {
      return ok(route, [{ inventoryId: 'inv-1', projectId: 'prj-e2e', itemId: 'flour', location: '원자재 창고 A-01-03', lotNo: null,
        quantity: 500, availableQuantity: 457.5, inventoryStatus: 'available' }])
    }
    if (pathname === '/api/production-runs/run-wide/labor') return ok(route, { productionRunId: 'run-wide', workedMinutes: 0, lines: [], people: [] })
    if (pathname === '/api/production-runs/run-wide/equipment-time') {
      return ok(route, { productionRunId: 'run-wide', defaultEquipmentId: null, suggestedMinutes: null, runningMinutes: 0,
        runningCost: 0, costComplete: true, lines: [] })
    }
    if (pathname === '/api/production-runs/run-wide/setups') {
      return ok(route, { productionRunId: 'run-wide', defaultEquipmentId: null, setupMinutes: 0, setupCost: 0, costComplete: true, lines: [] })
    }
    if (pathname === '/api/production-runs/run-wide/cost') {
      return ok(route, { productionRunId: 'run-wide', materialCost: 51000, costComplete: true, outputQuantity: 96, costPerUnit: 531.25,
        costBasis: 'CURRENT', costBasisAt: '2026-12-19T00:00:00Z', estimated: false, lines: [] })
    }
    if (pathname === '/api/production-runs/run-wide/by-product-value') {
      return ok(route, { productionRunId: 'run-wide', byProductValue: 0, valueComplete: true, costBasis: 'CURRENT',
        costBasisAt: '2026-12-19T00:00:00Z', estimated: false, lines: [] })
    }
    if (pathname === '/api/production-runs/run-wide/material-usage') return ok(route, { bomId: null, lines: [] })
    if (pathname === '/api/production-runs/run-wide/instruction') {
      return ok(route, { productionRunId: 'run-wide', open: true, instruction: null, checks: [], requiredSteps: 0, requiredDone: 0,
        complete: true, undone: [] })
    }
    if (pathname === '/api/production-runs/run-wide/quality-checklist') {
      return ok(route, { productionRunId: 'run-wide', required: 0, requiredPassed: 0, requiredMissing: 0, failed: 0, lines: [] })
    }
    return ok(route, [])
  })
}

test('the run detail keeps its right column inside a 1440px window', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  await mockRun(page)
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/runs/run-wide')
  const form = page.locator('#record-run-item')
  await expect(form).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('heading', { name: '실행 끝내기' })).toBeVisible()
  const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, window: window.innerWidth }))
  expect(widths.document).toBeLessThanOrEqual(widths.window)
  const right = await form.boundingBox()
  expect(right && right.x + right.width <= 1440).toBeTruthy()
  await context.close()
})
