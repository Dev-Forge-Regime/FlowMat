import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * Production runs, flow runs and closed deals a page at a time, against a mocked API; no screen asks for a whole list
 * (docs/architecture/adr/ADR-103-list-paging.md).
 */
const projectId = 'prj-run-pages'
const three = (index: number) => String(index).padStart(3, '0')
// Newest first, as the server gives them.
const newestFirst = <T>(make: (index: number) => T) => Array.from({ length: 130 }, (_, index) => make(129 - index))
const runs = newestFirst((index) => ({ productionRunId: `r${index}`, projectId, workflowId: 'wf', runNumber: `R-${three(index)}`, runStatus: 'finished',
  runType: 'actual', workOrderId: null, workOrderNumber: index === 9 ? 'WO-0042' : null, targetItemId: null, workflowRevisionId: 'v1', plannedOutputQty: 1,
  actualOutputQty: 1 }))
const flowRuns = newestFirst((index) => ({ flowRunId: `flow-${three(index)}`, projectId, workflowId: 'wf', workflowRevisionId: 'v1', productionRunId: null,
  runType: 'test', executionMode: 'manual', status: 'finished', inputPayload: { n: index }, outputPayload: null, startedAt: '2026-12-01T00:00:00Z',
  endedAt: '2026-12-01T00:00:00Z', requestedBy: 'demo-owner', loopLimitReached: false, loopLimitNodeIds: [] }))
const deals = newestFirst((index) => ({ opportunityId: `d${index}`, projectId, opportunityNumber: `OPP-${three(index)}`, partnerId: 'c', partnerName: 'Bakery',
  title: index === 3 ? 'Wedding cake' : `Bread ${index}`, stage: index > 125 ? 'lead' : 'won', expectedAmount: 1000, probability: 50, weightedAmount: 500,
  expectedCloseOn: null, ownerId: null, lostReason: null, note: null, salesOrderId: null, orderNumber: null, orderStatus: null, lines: [], version: 0,
  createdBy: 'demo-owner', createdAt: '2026-12-01T00:00:00Z', updatedBy: null, updatedAt: null }))

async function mockProject(page: Page, dealsNow: Record<string, unknown>[] = deals) {
  const reads: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    const moved = request.method() === 'PUT' ? /^\/api\/opportunities\/([^/]+)$/.exec(pathname) : null
    if (moved) {
      const at = dealsNow.findIndex((one) => one.opportunityId === moved[1])
      dealsNow[at] = { ...dealsNow[at], stage: (request.postDataJSON() as { stage: string }).stage, version: 1 }
      return ok(route, dealsNow[at])
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 400, body: 'Unexpected write' })
    const asked = new URL(request.url())
    reads.push(asked.pathname + asked.search)
    if (pathname === '/api/workflows') return ok(route, [{ workflowId: 'wf', projectId, workflowName: 'Line', workflowType: 'standard', workflowStatus: 'published' }])
    if (pathname === '/api/production-runs') return ok(route, runs)
    if (pathname === '/api/flow-runs') return ok(route, flowRuns)
    const flowRun = /^\/api\/flow-runs\/([^/]+)$/.exec(pathname)
    if (flowRun) return ok(route, flowRuns.find((one) => one.flowRunId === flowRun[1]) ?? null)
    if (pathname === '/api/opportunities') return ok(route, dealsNow)
    return ok(route, [])
  })
  await mockedLogin(page)
  const whole = () => reads.filter((one) => /^\/api\/(production-runs|flow-runs|opportunities|crm-activities)\?/.test(one) && !/(open=true|opportunityId=)/.test(one))
  return { reads, whole }
}

test('production runs page and are found by the run or the work order', async ({ page }) => {
  const { whole } = await mockProject(page)
  await page.goto(`/projects/${projectId}/runs`)
  const rows = page.getByRole('table', { name: 'Run list' }).getByRole('row')
  await expect(rows).toHaveCount(101)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(rows).toHaveCount(131)
  await page.getByLabel('Search runs').fill('wo-0042')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(1)).toContainText('R-009')
  await page.getByLabel('Search runs').fill('nothing')
  await expect(page.getByText('No runs match.')).toBeVisible()
  expect(whole()).toEqual([])
})

test('a flow run in the address is shown although no page read holds it', async ({ page }) => {
  const { reads, whole } = await mockProject(page)
  await page.goto(`/projects/${projectId}/runs?view=flow-runs&workflowId=wf&flowRunId=flow-004`)
  const choice = page.getByRole('combobox', { name: 'Flow Run', exact: true })
  await expect(choice).toHaveValue('flow-004')
  await expect(choice.getByRole('option')).toHaveCount(101)
  await expect(page.getByText('Requested Flow Run is unavailable')).toHaveCount(0)
  expect(reads.filter((one) => one === '/api/flow-runs/flow-004')).toHaveLength(1)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(choice.getByRole('option')).toHaveCount(130)
  await expect(choice).toHaveValue('flow-004')
  await page.goto(`/projects/${projectId}/runs?view=flow-runs&workflowId=wf&flowRunId=gone`)
  await expect(page.getByRole('alert')).toHaveText('Requested Flow Run is unavailable.')
  expect(whole()).toEqual([])
})

test('the board adds up every deal, reads the closed ones in pages and finds them', async ({ page }) => {
  const { whole } = await mockProject(page)
  await page.goto(`/projects/${projectId}/crm`)
  const won = page.getByRole('region', { name: 'Won' })
  await expect(page.getByLabel('Forecast')).toHaveText('Forecast of open deals: 2,000 won')
  await expect(won.getByRole('heading')).toContainText('126 · 126,000')
  const cards = won.locator('.crm-card')
  await expect(cards).toHaveCount(100)
  // The search has a row of its own: the first column starts where the search does.
  const left = async (it: Locator) => Math.round((await it.boundingBox())?.x ?? -1)
  const lead = page.getByRole('region', { name: 'Lead' })
  expect(await left(lead)).toBe(await left(page.getByRole('region', { name: 'Pipeline' })))
  await page.getByLabel('Search won and lost deals').fill('wedding')
  await expect(cards).toHaveCount(1)
  await expect(won.getByRole('heading')).toContainText('1 · 1,000')
  await cards.click()
  await expect(page.getByRole('region', { name: 'Deal OPP-003' })).toBeVisible()
  await page.getByLabel('Search won and lost deals').fill('nothing')
  await expect(won).toContainText('No deals match.')
  await expect(won.getByRole('heading')).toContainText('0 · 0')
  // The open deals and the chosen one stay.
  await expect(page.getByRole('region', { name: 'Lead' }).locator('.crm-card')).toHaveCount(4)
  await expect(page.getByRole('region', { name: 'Deal OPP-003' })).toBeVisible()
  expect(whole()).toEqual([])
})

test('a stage adds up to its cards right after a deal moves, searched for or not', async ({ page }) => {
  // Different amounts, so a sum of the wrong deals shows.
  const few = Array.from({ length: 12 }, (_, index) => ({ ...deals[index], title: index % 2 ? `Cake ${index}` : `Bread ${index}`,
    stage: ['lead', 'won', 'lost'][index % 3], expectedAmount: 1000 + index * index, weightedAmount: 500 + index }))
  await mockProject(page, few)
  await page.goto(`/projects/${projectId}/crm`)
  const adds = async (counts: Record<string, number>) => {
    for (const [name, count] of Object.entries(counts)) {
      const column = page.getByRole('region', { name, exact: true })
      const cards = column.locator('.crm-card')
      await expect(cards).toHaveCount(count)
      const amounts = (await cards.locator('span').allTextContents()).map((text) => Number(/· ([\d,]+)/.exec(text)?.[1].replaceAll(',', '')))
      await expect(column.getByRole('heading')).toContainText(`${count} · ${amounts.reduce((all, one) => all + one, 0).toLocaleString('en-US')}`)
    }
  }
  const move = async (from: string, title: string, to: string) => {
    await page.getByRole('region', { name: from, exact: true }).getByRole('button', { name: title }).click()
    await page.getByRole('combobox', { name: /^Stage/ }).selectOption(to)
    await page.getByRole('button', { name: 'Save stage' }).click()
  }
  await adds({ Lead: 4, Qualified: 0, Won: 4, Lost: 4 })
  await move('Lead', 'Bread 0', 'won')
  await adds({ Lead: 3, Qualified: 0, Won: 5, Lost: 4 })
  await page.getByLabel('Search won and lost deals').fill('cake')
  await adds({ Lead: 3, Won: 2, Lost: 2 })
  await move('Lead', 'Cake 3', 'won')
  await adds({ Lead: 2, Won: 3, Lost: 2 })
  await move('Won', 'Cake 1', 'qualified')
  await adds({ Lead: 2, Qualified: 1, Won: 2, Lost: 2 })
  // Moved to a column whose search does not find it: neither the card nor its amount is there.
  await move('Lead', 'Bread 6', 'won')
  await adds({ Lead: 1, Qualified: 1, Won: 2, Lost: 2 })
  await page.getByLabel('Search won and lost deals').fill('')
  await adds({ Lead: 1, Qualified: 1, Won: 6, Lost: 4 })
})
