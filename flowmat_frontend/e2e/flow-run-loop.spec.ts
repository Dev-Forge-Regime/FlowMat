import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// A run through a loop (docs/architecture/adr/ADR-086-executor-flow-loops.md decisions 2 and 7): each step on the loop
// says which pass it is of the revision's limit, and a run a loop stopped at that limit says where. The API is answered
// here; the real one is in ExecutorLoopIntegrationTest.
test('steps on a loop say their pass, and a run at the loop limit says where', async ({ page }) => {
  const now = new Date().toISOString()
  const run = (flowRunId: string, loopLimitNodeIds: string[]) => ({ flowRunId, workflowRevisionId: 'rev-l',
    productionRunId: null, executionMode: 'graph', runType: 'actual', status: 'finished', startedAt: now, endedAt: now,
    loopLimitReached: loopLimitNodeIds.length > 0, loopLimitNodeIds })
  const connection = (connectionId: string, fromProcessId: string, toProcessId: string) =>
    ({ connectionId, fromProcessId, toProcessId, failurePolicy: 'stop' })
  const steps = (nodes: string[]) => nodes.map((nodeId, index) => ({ stepId: `step-${index + 1}`, nodeId,
    sequenceNo: index + 1, status: 'completed', sourceStepId: null, sourceConnectionId: null, errorCode: null, errorMessage: null }))

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'GET') {
      if (pathname === '/api/workflows') return ok(route, [{ workflowId: 'wf-l', projectId: 'prj-l', workflowName: 'Bake until it passes' }])
      if (pathname === '/api/workflows/wf-l/revisions') return ok(route, [{ workflowRevisionId: 'rev-l', workflowId: 'wf-l',
        revisionNo: 1, status: 'published', publishedAt: now }])
      if (pathname === '/api/workflows/wf-l/revisions/rev-l') return ok(route, { workflowRevisionId: 'rev-l', revisionNo: 1,
        status: 'published', snapshot: { loopPasses: 2,
          processes: [{ processId: 'in', processName: 'Receive' }, { processId: 'bake', processName: 'Bake' },
            { processId: 'gate', processName: 'Passed?', nodeType: 'exclusive' }, { processId: 'out', processName: 'Done' }],
          connections: [connection('c1', 'in', 'bake'), connection('c2', 'bake', 'gate'), connection('c3', 'gate', 'bake'),
            connection('c4', 'gate', 'out')] } })
      if (pathname === '/api/flow-runs') return ok(route, [run('run-limit', ['bake']), run('run-left', [])])
      if (pathname === '/api/flow-runs/run-limit/steps') return ok(route, steps(['in', 'bake', 'gate', 'bake', 'gate']))
      if (pathname === '/api/flow-runs/run-left/steps') return ok(route, steps(['in', 'bake', 'gate', 'out']))
      if (pathname === '/api/flow-runs/run-limit/events') return ok(route, [{ eventId: 'e1', flowRunId: 'run-limit', stepId: 'step-5',
        eventType: 'connection_filtered', occurredAt: now, payload: { connectionId: 'c3', targetNodeId: 'bake', reason: 'loop_limit', quantity: 8 },
        payloadJson: '{"connectionId":"c3","targetNodeId":"bake","reason":"loop_limit","quantity":8}' }])
      if (/\/result$/.test(pathname)) return ok(route, { format: 'flowmat.run-result', formatVersion: 1, failure: null })
      return ok(route, [])
    }
    await route.fulfill({ status: 404, contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null, message: `Unmocked ${request.method()} ${pathname}` }) })
  })

  await mockedLogin(page)
  await page.goto('/projects/prj-l/runs?view=flow-runs&flowRunId=run-limit')
  const limit = page.getByRole('note').filter({ hasText: 'Loop limit reached' })
  await expect(limit).toHaveText('Loop limit reached at Bake')
  await expect(page.getByRole('group', { name: 'Flow step 2', exact: true })).toContainText('Pass 1/2')
  await expect(page.getByRole('group', { name: 'Flow step 4', exact: true })).toContainText('Pass 2/2')
  await expect(page.getByRole('group', { name: 'Flow step 1', exact: true })).not.toContainText('Pass')

  // Its event says the limit stopped the connection, not its condition.
  await expect(page.getByRole('listitem').filter({ hasText: 'connection_filtered' })).toContainText('c3 (loop limit reached)')

  // A run that left its loop has its passes and no notice.
  await page.goto('/projects/prj-l/runs?view=flow-runs&flowRunId=run-left')
  await expect(page.getByRole('group', { name: 'Flow step 2', exact: true })).toContainText('Pass 1/2')
  await expect(page.getByRole('group', { name: 'Flow step 4', exact: true })).not.toContainText('Pass')
  await expect(limit).toHaveCount(0)
})
