import { expect, test, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * The Collaborate tab's workflow list against a mocked API: choosing another workflow of the project opens its editor, and
 * what was done in the one left behind stays there, also when a workflow is opened again and its canvas is already known.
 */
const workflow = (workflowId: string, workflowName: string) => ({ workflowId, projectId: 'prj-e2e', workflowName, workflowDesc: null,
  workflowType: 'standard', workflowStatus: 'draft' })
const node = (workflowId: string, processId: string, processName: string) => ({ processId, projectId: 'prj-e2e', workflowId,
  processName, processType: 'process', nodeType: 'process', processStatus: 'ready', colorScheme: 'slate', posX: 80, posY: 120,
  width: 150, height: 72, processDesc: null, version: 1, versionNonce: 1 })

const workflows = [workflow('wf-bread', 'Bread'), workflow('wf-cake', 'Cake')]
const processes = [node('wf-bread', 'proc-knead', 'Knead'), node('wf-cake', 'proc-whip', 'Whip')]

async function switchTo(page: Page, workflowId: string, processId: string) {
  await page.getByRole('button', { name: 'Collaborate', exact: true }).or(page.getByRole('tab', { name: 'Collaborate', exact: true })).click()
  await page.getByTitle('Switch workflow').selectOption(workflowId)
  await expect(page).toHaveURL(`/projects/prj-e2e/workflows/${workflowId}`)
  await expect(page.locator(`.react-flow__node[data-id="${processId}"]`)).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
}

test('another workflow of the project opens from the Collaborate tab, with a history of its own', async ({ page }) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'PUT' && pathname === '/api/processes/proc-knead') {
      return ok(route, { ...processes[0], ...request.postDataJSON(), version: 2 })
    }
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: `Unmocked ${request.method()} ${pathname}` }) })
    }
    const canvas = /^\/api\/workflows\/([^/]+)\/canvas$/.exec(pathname)
    if (canvas) {
      return ok(route, { workflow: workflows.find((one) => one.workflowId === canvas[1]), graphSeq: 0,
        processes: processes.filter((one) => one.workflowId === canvas[1]), processIos: [], connections: [], annotations: [],
        currentUserRole: 'owner' })
    }
    if (pathname.endsWith('/editor-document')) {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/workflows') return ok(route, workflows)
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-bread')
  await expect(page.locator('.react-flow__node[data-id="proc-knead"]')).toBeVisible({ timeout: 15_000 })
  await switchTo(page, 'wf-cake', 'proc-whip')
  await switchTo(page, 'wf-bread', 'proc-knead')

  // A change here can be undone here, and not from the other workflow.
  const home = page.getByRole('button', { name: 'Home', exact: true }).or(page.getByRole('tab', { name: 'Home', exact: true }))
  const undo = page.locator('.ribbon-button').filter({ hasText: 'Undo' })
  await page.getByRole('button', { name: 'Pointer', exact: true }).first().click()
  await page.locator('.react-flow__node[data-id="proc-knead"]').click({ position: { x: 24, y: 18 } })
  await page.locator('.workspace-panel--right').getByRole('button', { name: 'Save Node' }).click()
  await home.click()
  await expect(undo).toBeEnabled()
  await switchTo(page, 'wf-cake', 'proc-whip')
  await home.click()
  await expect(undo).toBeDisabled()
})
