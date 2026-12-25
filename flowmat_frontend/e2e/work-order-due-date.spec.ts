import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'Asia/Seoul' })

/**
 * A work order's due date (docs/status/ROADMAP-2026-11-23.md MES-1) against a mocked API: the list judges lateness by the
 * due date rather than the planned end, and an edit sends the due date with the version it was opened on; a 409 shows.
 */
test('the work order list marks lateness by the due date and an edit sends its version', async ({ page }) => {
  const order = (workOrderId: string, workOrderNumber: string, workOrderTitle: string, workOrderStatus: string,
    plannedEndAt: string | null, dueDate: string | null) => ({
    workOrderId, projectId: 'prj-e2e', workflowId: null, workOrderNumber, workOrderTitle, workOrderStatus, priority: 'normal',
    targetItemId: null, targetQuantity: 5, plannedStartAt: null, plannedEndAt, actualStartAt: null, actualEndAt: null,
    instruction: null, assignedTo: null, approvedBy: null, approvedAt: null, producedQuantity: 0, runCount: 0, bomId: null,
    instructionUrl: null, equipmentId: null, optionalItemIds: [], dueDate, version: 3,
  })
  const orders = [
    order('wo-past', 'WO-0001', 'Past its promise', 'approved', '2020-01-01T00:00:00Z', '2020-01-02'),
    order('wo-ends', 'WO-0002', 'Ends after its promise', 'draft', '2099-02-10T00:00:00Z', '2099-02-01'),
    order('wo-fine', 'WO-0003', 'Kept promise', 'draft', '2099-01-10T00:00:00Z', '2099-02-01'),
    order('wo-none', 'WO-0004', 'No promise', 'draft', '2099-01-10T00:00:00Z', null),
  ]
  let sent: Record<string, unknown> | null = null

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    const method = request.method()
    if (await answerAuth(route, pathname)) return
    if (method === 'PUT' && pathname === '/api/work-orders/wo-fine') {
      sent = request.postDataJSON()
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
        message: 'WO-0003 changed since it was opened; reload it and try again.' }) })
    }
    if (method !== 'GET') {
      return route.fulfill({ status: 404, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: `Unmocked ${method} ${pathname}` }) })
    }
    if (pathname === '/api/work-orders') return ok(route, orders)
    return ok(route, [])
  })

  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/runs?view=work-orders')

  await expect(page.getByRole('row', { name: /Past its promise/ })).toContainText('Late: due 2020-01-02')
  await expect(page.getByRole('row', { name: /Ends after its promise/ })).toContainText('Ends after due 2099-02-01')
  await expect(page.getByRole('row', { name: /Kept promise/ })).toContainText('Due 2099-02-01')
  await expect(page.getByRole('row', { name: /No promise/ })).not.toContainText('Due')

  await page.getByRole('row', { name: /Kept promise/ }).getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('Due date')).toHaveValue('2099-02-01')
  await page.getByLabel('Due date').fill('2099-01-20')
  await page.getByRole('button', { name: /^Save/ }).click()
  await expect(page.getByText('WO-0003 changed since it was opened; reload it and try again.')).toBeVisible()
  expect(sent).toMatchObject({ dueDate: '2099-01-20', expectedVersion: 3 })
})
