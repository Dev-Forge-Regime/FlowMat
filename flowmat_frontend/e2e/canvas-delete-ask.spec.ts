import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// Deleting a process that would take a connection with it asks in the app first.

test('a connected process is deleted only after the app has asked', async ({ page }) => {
  const workflow = { workflowId: 'wf-ask', projectId: 'prj-e2e', workflowName: 'Asked', workflowDesc: null,
    workflowType: 'standard', workflowStatus: 'draft' }
  const node = (processId: string, processName: string, posX: number) => ({ processId, projectId: 'prj-e2e',
    workflowId: 'wf-ask', processName, processType: 'process', nodeType: 'process', processStatus: 'ready',
    colorScheme: 'slate', posX, posY: 160, width: 150, height: 72, processDesc: null, version: 1, versionNonce: 1 })
  const connection = { connectionId: 'conn-ask', projectId: 'prj-e2e', workflowId: 'wf-ask', fromProcessId: 'proc-mix',
    toProcessId: 'proc-bake', fromIoId: null, toIoId: null, sourceHandle: 'out-default', targetHandle: 'in-default',
    connectionType: 'material_flow', connectionLabel: null, flowRate: null, unit: null, delayTimeSec: 0, lossRate: 0,
    priority: 1, conditionExpr: null, capacity: null, failurePolicy: 'stop', defaultRoute: false, splitKind: null,
    splitValue: null, version: 1, versionNonce: 1 }
  const writes: string[] = []

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (route.request().method() !== 'GET') {
      if (!pathname.endsWith('/presence')) writes.push(`${route.request().method()} ${pathname}`)
      return ok(route, null)
    }
    if (pathname === '/api/workflows/wf-ask/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [node('proc-mix', 'Mix', 80), node('proc-bake', 'Bake', 480)],
        processIos: [], connections: [connection], annotations: [], currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-ask/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-ask')

  const mix = page.locator('.react-flow__node[data-id="proc-mix"]')
  const question = page.getByRole('dialog', { name: /will also remove 1 connected connection/ })
  await mix.click()
  await page.keyboard.press('Delete')
  await expect(question).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await expect(mix).toBeVisible()
  expect(writes).toEqual([])

  // Refused, so the process is still the one selected.
  await page.keyboard.press('Delete')
  await question.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(() => writes.filter((write) => write.startsWith('DELETE ') && write.includes('proc-mix'))).toHaveLength(1)
  await expect(mix).toHaveCount(0)
})
