import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// A webhook from the node inspector (docs/architecture/adr/ADR-084-webhook-executor.md): the node names an approved POST
// operation of the project's HTTP profile, never a URL, and the reason the server cannot send is shown before a run.
const projectId = 'prj-hook'
const workflow = { workflowId: 'wf-hook', projectId, workflowName: 'Notify', workflowType: 'standard', workflowStatus: 'draft' }
const profile = { profileId: 'profile-hook', projectId, name: 'Orders API', baseOrigin: 'https://orders.example.com',
  credentialAlias: null, enabled: true, version: 1, currentRevision: 2, profileVersionId: 'hook-v2',
  operations: [
    { operationId: 'notify', method: 'POST', relativePath: '/hooks/flow', successStatuses: [200] },
    { operationId: 'status', method: 'GET', relativePath: '/status', successStatuses: [200] },
  ], createdAt: '', updatedAt: '' }
const process = { processId: 'node-hook', projectId, workflowId: workflow.workflowId, processName: 'Tell orders', processType: 'process',
  nodeType: 'process', processStatus: 'ready', colorScheme: 'sky', posX: 200, posY: 160, width: 180, height: 80,
  version: 1, versionNonce: 1 }

test('an editor chooses a profile operation for the webhook and sees that the server has webhooks off', async ({ page }) => {
  let executor = { processId: process.processId, executorId: null as string | null, executorVersion: null as string | null,
    config: null as Record<string, unknown> | null, version: 0 }
  let saved: Record<string, unknown> | null = null
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    const method = request.method()
    if (await answerAuth(route, pathname)) return
    if (pathname === `/api/processes/${process.processId}/executor`) {
      if (method === 'PUT') {
        saved = request.postDataJSON() as Record<string, unknown>
        executor = { ...executor, executorId: saved.executorId as string, executorVersion: '1.0.0',
          config: saved.config as Record<string, unknown>, version: executor.version + 1 }
      }
      return ok(route, executor)
    }
    if (method !== 'GET') return route.fulfill({ status: 404, contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null, message: 'Unexpected mutation' }) })
    if (pathname === '/api/node-executors') return ok(route, [
      { executorId: 'data.transform', version: '1.0.0', kind: 'builtin', sideEffects: 'none', timeoutSeconds: 10, title: 'Data transform', unavailableReason: null },
      { executorId: 'webhook.post', version: '1.0.0', kind: 'http', sideEffects: 'external', timeoutSeconds: 30, title: 'Webhook (POST)',
        unavailableReason: 'Webhooks are turned off on this server.' },
    ])
    if (pathname === '/api/project-members') return ok(route, [{ projectMemberId: 'member', projectId,
      userId: 'demo-owner', projectRole: 'editor', memberStatus: 'active' }])
    if (pathname === '/api/workflows') return ok(route, [workflow])
    if (pathname === `/api/workflows/${workflow.workflowId}/canvas`) return ok(route, {
      workflow, graphSeq: 0, processes: [process], processIos: [], connections: [], annotations: [], currentUserRole: 'editor' })
    if (pathname.endsWith('/editor-document')) return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 },
      nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    if (pathname.endsWith('/execution-policy')) return ok(route, { processId: process.processId, version: 0 })
    if (pathname.endsWith('/execution-binding')) return ok(route, { processId: process.processId, profileVersionId: null,
      operationId: null, outputPortId: null, requestMappingJson: null, responseMappingJson: null, version: 0 })
    if (pathname === `/api/projects/${projectId}/http-profiles`) return ok(route, [profile])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/workflows/${workflow.workflowId}`)
  await page.locator('.react-flow__node').filter({ hasText: 'Tell orders' }).click()

  const panel = page.getByRole('region', { name: 'Webhook', exact: true })
  await expect(panel.getByRole('note', { name: 'Webhook unavailable' })).toHaveText('Webhooks are turned off on this server.')
  await expect(panel).toContainText('No webhook.')
  await panel.getByRole('button', { name: 'Send a webhook' }).click()
  const form = panel.getByRole('form', { name: 'Webhook settings' })
  await form.getByLabel('HTTP profile').selectOption('hook-v2')
  // Only POST operations: a webhook changes the other system.
  await expect(form.getByLabel('POST operation').locator('option')).toHaveText(['Choose an operation', 'notify · /hooks/flow'])
  await form.getByLabel('POST operation').selectOption('notify')
  await form.getByRole('checkbox').check()
  await form.getByRole('button', { name: 'Save webhook' }).click()

  await expect(panel.getByRole('status')).toHaveText('Saved. Publish a revision to use the webhook in new runs.')
  expect(saved).toEqual({ executorId: 'webhook.post', expectedVersion: 0,
    config: { profileVersionId: 'hook-v2', operationId: 'notify', idempotent: true } })
  await expect(panel).toContainText('Sends with notify of Orders API · receiver is idempotent.')
})
