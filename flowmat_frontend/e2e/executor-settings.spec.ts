import { expect, test, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// A pack node's executor settings from the node inspector (ADR-096): the form is drawn from what the executor describes.
const projectId = 'prj-settings'
const workflow = { workflowId: 'wf-settings', projectId, workflowName: 'Signal', workflowType: 'standard', workflowStatus: 'draft' }
const process = { processId: 'node-smooth', projectId, workflowId: workflow.workflowId, processName: 'Smooth signal',
  processType: 'process', nodeType: 'process', processStatus: 'ready', colorScheme: 'sky', posX: 200, posY: 160, width: 180,
  height: 80, version: 1, versionNonce: 1 }
const field = (name: string, label: string, type: string, extra: Record<string, unknown> = {}) => ({ name, label, type,
  required: true, min: null, max: null, choices: [], dependsOn: null, dependsOnValues: [], ...extra })
const descriptor = { executorId: 'signal.transform', version: '1.0.0', kind: 'builtin', sideEffects: 'none',
  timeoutSeconds: 10, title: 'Signal transform', unavailableReason: null, settings: [
    field('operation', 'Operation', 'CHOICE', { choices: [{ value: 'moving-average', label: 'Moving average' },
      { value: 'decimate', label: 'Decimate' }] }),
    field('window', 'Window (samples)', 'INTEGER', { min: 2, max: 1000, dependsOn: 'operation', dependsOnValues: ['moving-average'] }),
    field('factor', 'Keep every Nth sample', 'INTEGER', { min: 2, max: 1000, dependsOn: 'operation', dependsOnValues: ['decimate'] }),
  ] }
const packConfig = { operation: 'moving-average', window: 5 }

async function open(page: Page, role: 'editor' | 'viewer') {
  const server = { config: { ...packConfig } as Record<string, unknown>, version: 1, reject: '', sent: [] as unknown[] }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    const method = request.method()
    const refuse = (status: number, message: string) => route.fulfill({ status, contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null, message }) })
    if (await answerAuth(route, pathname)) return
    const executor = () => ({ processId: process.processId, executorId: 'signal.transform', executorVersion: '1.0.0',
      config: server.config, version: server.version,
      packDefault: { packId: 'signal-processing', packVersion: '0.2.0', nodeTypeId: 'smooth-signal', config: packConfig } })
    if (pathname === `/api/processes/${process.processId}/executor`) {
      if (method !== 'PUT') return ok(route, executor())
      const body = request.postDataJSON() as { config: Record<string, unknown>; expectedVersion: number }
      server.sent.push(body)
      if (body.expectedVersion !== server.version) {
        return refuse(409, 'expectedVersion changed; reload the node\'s executor before saving.')
      }
      if (server.reject) return refuse(400, server.reject)
      server.config = body.config
      server.version += 1
      return ok(route, executor())
    }
    if (method !== 'GET') return refuse(404, 'Unexpected mutation')
    if (pathname === '/api/node-executors') return ok(route, [descriptor])
    if (pathname === '/api/project-members') return ok(route, [{ projectMemberId: 'member', projectId,
      userId: 'demo-owner', projectRole: role, memberStatus: 'active' }])
    if (pathname === '/api/workflows') return ok(route, [workflow])
    if (pathname === `/api/workflows/${workflow.workflowId}/canvas`) return ok(route, {
      workflow, graphSeq: 0, processes: [process], processIos: [], connections: [], annotations: [], currentUserRole: role })
    if (pathname.endsWith('/editor-document')) return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 },
      nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    if (pathname.endsWith('/execution-policy')) return ok(route, { processId: process.processId, version: 0 })
    if (pathname.endsWith('/execution-binding')) return ok(route, { processId: process.processId, profileVersionId: null,
      operationId: null, outputPortId: null, requestMappingJson: null, responseMappingJson: null, version: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/workflows/${workflow.workflowId}`)
  await page.locator('.react-flow__node').filter({ hasText: 'Smooth signal' }).click()
  return { server, panel: page.getByRole('region', { name: 'Executor settings', exact: true }) }
}

test('an editor changes the window, keeps it through a conflict and a refusal, and restores the pack value', async ({ page }) => {
  const { server, panel } = await open(page, 'editor')
  await expect(panel).toContainText('Window (samples)')
  await panel.getByRole('button', { name: 'Change settings' }).click()
  const form = panel.getByRole('form', { name: 'Executor settings form' })
  const window = form.getByLabel('Window (samples)')
  await expect(window).toHaveValue('5')
  await expect(form.getByLabel('Keep every Nth sample')).toHaveCount(0)

  await window.fill('1')
  await form.getByRole('button', { name: 'Save settings' }).click()
  await expect(form.getByRole('alert')).toHaveText('Enter a whole number from 2 to 1000.')
  expect(server.sent).toEqual([])

  // Someone else saves first: what was typed stays, and saving again is a choice to overwrite.
  await window.fill('3')
  server.config = { operation: 'moving-average', window: 7 }
  server.version = 2
  await form.getByRole('button', { name: 'Save settings' }).click()
  await expect(form).toContainText('Someone else changed these settings while you were editing.')
  await expect(form).toContainText('Window (samples) 7')
  await expect(window).toHaveValue('3')

  server.reject = 'config.window must be a whole number from 2 to 1000.'
  await form.getByRole('button', { name: 'Save over their change' }).click()
  await expect(form.getByRole('alert').filter({ hasText: 'config.window' })).toBeVisible()
  await expect(window).toHaveAttribute('aria-invalid', 'true')

  server.reject = ''
  await form.getByRole('button', { name: 'Save over their change' }).click()
  await expect(panel.getByRole('status')).toHaveText('Saved. Publish a revision to use the change in new runs.')
  expect(server.config).toEqual({ operation: 'moving-average', window: 3 })

  await panel.getByRole('button', { name: 'Change settings' }).click()
  await form.getByRole('button', { name: 'Restore pack values' }).click()
  await expect(window).toHaveValue('5')
  await form.getByRole('button', { name: 'Save settings' }).click()
  await expect(panel.getByRole('status')).toBeVisible()
  expect(server.config).toEqual(packConfig)
})

test('a viewer sees the settings and cannot change them', async ({ page }) => {
  const { panel } = await open(page, 'viewer')
  await expect(panel).toContainText('Moving average')
  await expect(panel.getByRole('button')).toHaveCount(0)
})
