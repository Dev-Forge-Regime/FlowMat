import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// One equipment's planned order beside the suggested one (ADR-039). Read only.

const placement = (workOrderNumber: string, start: string, end: string, changeoverMinutes: number, lateMinutes: number) =>
  ({ workOrderNumber, start, end, changeoverMinutes, lateMinutes, lateBasis: 'due_date' })

const snapshot = {
  equipmentId: 'e1', from: '2030-01-07T00:00:00Z', horizonEnd: '2030-02-04T00:00:00Z',
  jobs: [{ workOrderId: 'w1', workOrderNumber: 'WO-1', item: 'i1', fixed: false }, { workOrderId: 'w2', workOrderNumber: 'WO-2', item: 'i2', fixed: false }],
  leftOut: [{ workOrderNumber: 'WO-3', reason: 'no target quantity' }],
  plan: { order: ['WO-1', 'WO-2'], changeoverMinutes: 90, lateMinutes: 0, unplaced: 0,
    placements: [placement('WO-1', '2030-01-07T09:00:00Z', '2030-01-07T11:00:00Z', 30, 0), placement('WO-2', '2030-01-07T11:00:00Z', '2030-01-07T15:00:00Z', 60, 0)] },
  currentRule: { order: ['WO-2', 'WO-1'], changeoverMinutes: 30, lateMinutes: 45, unplaced: 0,
    placements: [placement('WO-2', '2030-01-07T09:00:00Z', '2030-01-07T12:00:00Z', 0, 0), placement('WO-1', '2030-01-07T12:00:00Z', '2030-01-07T14:00:00Z', 30, 45)] },
}

async function open(page: import('@playwright/test').Page, mes: boolean, answer: unknown) {
  const writes: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/api/projects/prj-e2e/edition') return ok(route, { projectId: 'prj-e2e', erp: true, mes, flow: true, version: 1, updatedBy: null, updatedAt: null })
    if (await answerAuth(route, pathname)) return
    if (route.request().method() !== 'GET') { writes.push(pathname); return ok(route, null) }
    if (pathname === '/api/equipments') return ok(route, [{ equipmentId: 'e1', projectId: 'prj-e2e', equipmentCode: 'M-1', equipmentName: 'Mixer', equipmentType: 'mixer', equipmentStatus: 'active', details: {} }])
    if (pathname === '/api/equipment-load/sequence-snapshot') return ok(route, answer)
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.evaluate(() => {
    history.pushState({}, '', '/projects/prj-e2e/sequence')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  return writes
}

test('the two orders and how they differ are read side by side, and nothing is written', async ({ page }) => {
  const writes = await open(page, true, snapshot)
  const difference = page.getByRole('table', { name: 'Difference' })
  await expect(page.getByText('Following this suggestion, 1 more work order would be late.')).toBeVisible()
  await expect(difference.getByRole('row', { name: /Changeover time/ })).toContainText('1 h less')
  await expect(difference.getByRole('row', { name: /Total lateness/ })).toContainText('45 min more')
  await expect(difference.getByRole('row', { name: /Late work orders/ })).toContainText('1 more')
  await expect(page.getByRole('table', { name: 'Planned order' }).getByRole('row').nth(1)).toContainText('WO-1')
  const suggested = page.getByRole('table', { name: 'Suggested order' })
  await expect(suggested.getByRole('row').nth(1)).toContainText('WO-2')
  await expect(suggested.getByRole('row', { name: /WO-1/ })).toContainText('45 min late')
  await expect(page.getByRole('region', { name: 'Left out' })).toContainText('WO-3: no target quantity')
  await expect(page.getByText('It is only a suggestion: nothing is changed.')).toBeVisible()
  await expect(page.getByRole('button', { name: /apply|save|approve/i })).toHaveCount(0)
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Work order sequence' })).toBeVisible()
  expect(writes).toEqual([])
})

test('a week with nothing to compare says so', async ({ page }) => {
  await open(page, true, { ...snapshot, jobs: [], leftOut: [], plan: { ...snapshot.plan, order: [], placements: [] }, currentRule: { ...snapshot.currentRule, order: [], placements: [] } })
  await expect(page.getByText('No work order is planned on this equipment this week.')).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
})

test('with MES off the menu has no entry and the address says why', async ({ page }) => {
  await open(page, false, snapshot)
  await expect(page.getByText('This project has the MES module off.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Work order sequence' })).toHaveCount(0)
})
