import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * Nonconformities and warehouse tasks a page at a time, and the quality files read in pages, against a mocked API; no screen asks for
 * a whole list (docs/architecture/adr/ADR-103-list-paging.md).
 */
const projectId = 'prj-quality-pages'
const three = (index: number) => String(index).padStart(3, '0')
// Newest first, as the server gives them.
const newestFirst = <T>(make: (index: number) => T) => Array.from({ length: 130 }, (_, index) => make(129 - index))
const ncrs = newestFirst((index) => ({ nonconformityId: `n${index}`, projectId, ncrNo: `NCR-${three(index)}`, title: index === 5 ? 'Sour milk' : `Dent ${index}`,
  description: null, severity: 'minor', status: index === 7 ? 'closed' : 'open', itemId: null, itemCode: null, lotId: null, lotNo: null, productionRunId: null,
  runNumber: null, rootCause: null, disposition: 'pending', raisedBy: 'demo-owner', raisedAt: '2026-12-01T00:00:00Z', closedBy: null, closedAt: null,
  closureNote: null, verificationResult: null, verificationNote: null, verifiedBy: null, verifiedAt: null, verificationDueDate: null,
  verificationOverdue: false, defects: [], actions: [], openActions: 0, overdueActions: 0 }))
const tasks = newestFirst((index) => ({ taskId: `t${index}`, projectId, taskNo: `WT-${three(index)}`, taskType: 'putaway', status: index % 2 ? 'done' : 'open',
  inventoryId: 's', itemId: 'milk', itemCode: 'MILK', itemName: 'Milk', lotId: null, lotNo: null, quantity: 1, fromLocation: 'DOCK', toLocation: `BIN-${three(index)}`,
  workOrderId: null, workOrderNumber: null, note: null, createdBy: 'demo-owner', createdAt: '2026-12-01T00:00:00Z', finishedBy: null, finishedAt: null,
  transferId: null, cancelReason: null, assignedTo: index % 20 === 0 ? 'demo-owner' : null, allocationId: null }))
const inspections = Array.from({ length: 620 }, (_, index) => ({ inspectionId: `q${index}`, projectId, inspectionType: 'Visual', resultStatus: 'pass',
  measuredValue: null, standardMin: null, standardMax: null, unit: null, itemCode: 'MILK', lotNo: null, runNumber: null, inspectedBy: 'demo-owner', note: null,
  inspectedAt: new Date(Date.now() - (index < 610 ? 1 : 60) * 86_400_000).toISOString() }))

async function mockProject(page: Page) {
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') return route.fulfill({ status: 400, body: 'Unexpected write' })
    const asked = new URL(request.url())
    reads.push(asked.pathname + asked.search)
    if (pathname === '/api/nonconformities') return ok(route, ncrs)
    if (pathname === '/api/warehouse-tasks') return ok(route, tasks)
    if (pathname === '/api/quality-inspections') return ok(route, inspections)
    if (pathname === '/api/items') return ok(route, [{ itemId: 'milk', projectId, itemCode: 'MILK', itemName: 'Milk', itemStatus: 'active', lotManageYn: 'N', unitId: 'kg' }])
    if (pathname === '/api/quality/summary') return ok(route, { inspections: 0, passed: 0, failed: 0, passRate: null, openDefects: 0,
      resolvedDefects: 0, defectsByType: [], failuresByCheck: [], byItem: [] })
    return ok(route, [])
  })
  await mockedLogin(page)
  // A list without a condition that keeps it short.
  const whole = () => reads.filter((one) => /^\/api\/(nonconformities|warehouse-tasks|quality-inspections|defects)\?/.test(one)
    && !/(status=open|productionRunId=|lotId=|workOrderId=|openOnly=true)/.test(one))
  return { reads, whole }
}

test('nonconformities page and search, and the open one stays open; the file is read to its end', async ({ page }) => {
  const { reads, whole } = await mockProject(page)
  await page.goto(`/projects/${projectId}/inventory?tab=quality`)
  const section = page.getByRole('region', { name: 'Nonconformities' })
  const rows = section.getByRole('table', { name: 'Nonconformity list' }).getByRole('row')
  await expect(rows).toHaveCount(101)
  await expect(section).toContainText('The newest 100 are shown; there are more.')
  await section.getByLabel('Search nonconformities').fill('sour')
  await expect(rows).toHaveCount(2)
  await rows.nth(1).getByRole('button', { name: 'Open' }).click()
  await expect(section.getByRole('article', { name: 'Nonconformity NCR-005' })).toBeVisible()
  await section.getByLabel('Search nonconformities').fill('nothing')
  await expect(section).toContainText('No nonconformities match.')
  await expect(section.getByRole('article', { name: 'Nonconformity NCR-005' })).toBeVisible()
  await section.getByLabel('Search nonconformities').fill('')
  await section.getByLabel('Nonconformity status').selectOption('closed')
  await expect(rows).toHaveCount(2)

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Inspections CSV' }).click()
  // The last 30 days: 610 of the 620, over two pages.
  expect((await readFile(await (await download).path(), 'utf8')).trim().split('\r\n')).toHaveLength(611)
  expect(reads.filter((one) => one.startsWith('/api/quality-inspections/search') && one.includes('from='))).toHaveLength(2)
  expect(whole()).toEqual([])
})

test('warehouse tasks page, search and narrow by who does them on the server', async ({ page }) => {
  const { whole } = await mockProject(page)
  await page.goto(`/projects/${projectId}/inventory?tab=tasks`)
  const section = page.getByRole('region', { name: 'Warehouse tasks' })
  const rows = section.getByRole('table', { name: 'Task list' }).getByRole('row')
  await expect(rows).toHaveCount(66)
  await section.getByLabel('Task status').selectOption('')
  await expect(rows).toHaveCount(101)
  await section.getByRole('button', { name: 'Show more' }).click()
  await expect(rows).toHaveCount(131)
  await section.getByLabel('Assigned to').selectOption('me')
  await expect(rows).toHaveCount(8)
  await section.getByLabel('Assigned to').selectOption('nobody')
  await section.getByLabel('Search tasks').fill('bin-12')
  await expect(rows).toHaveCount(10)
  await section.getByLabel('Search tasks').fill('nowhere')
  await expect(section).toContainText('No tasks match.')
  expect(whole()).toEqual([])
})

test('a nonconformity says how bad it is in Korean, and the tasks keep their distance from what is under them', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  await mockProject(page)
  await page.goto(`/projects/${projectId}/inventory?tab=quality`)
  const section = page.getByRole('region', { name: '부적합', exact: true })
  await expect(section.getByRole('table').getByRole('row').nth(1)).toContainText('경미')
  await section.getByRole('table').getByRole('button', { name: '열기' }).first().click()
  await expect(section.getByText(/^경미 · /)).toBeVisible()
  await expect(section).not.toContainText('minor')
  await page.goto(`/projects/${projectId}/inventory?tab=tasks`)
  await page.getByRole('combobox', { name: '작업 상태' }).selectOption('')
  const table = page.getByRole('table', { name: '작업 목록' })
  const more = page.getByText(/^새것부터 100건을/)
  await expect(more).toBeVisible()
  const [above, below] = [await table.boundingBox(), await more.boundingBox()]
  expect((below?.y ?? 0) - (above?.y ?? 0) - (above?.height ?? 0)).toBeGreaterThanOrEqual(8)
})
