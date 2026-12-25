import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// A step that runs through its node's executor (ADR-082), the reason the run failed, and the result file
// (docs/domain/run-result-export.md). The API is answered here; the real one is in executor-flow-real-api.spec.ts.
test('a step runs through its executor, the failure says why, and the result downloads as JSON and YAML', async ({ page }) => {
  const now = new Date().toISOString()
  let calls: Record<string, unknown>[] = []
  let sentRequestId: unknown = null
  const step = { stepId: 'step-check', nodeId: 'node-check', sequenceNo: 1, status: 'planned', sourceStepId: null,
    sourceConnectionId: null, errorCode: null as string | null, errorMessage: null as string | null }
  const run = { flowRunId: 'run-x', workflowRevisionId: 'rev-x', productionRunId: null, executionMode: 'graph',
    runType: 'actual', status: 'running', startedAt: now, endedAt: null }
  const failure = { errorCode: 'CHECK_FAILED', errorMessage: 'The batch has no rows.', stepId: 'step-check',
    nodeId: 'node-check', nodeName: 'Check batch' }

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { searchParams } = new URL(request.url())
    const pathname = mockedPath(request)
    const method = request.method()
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/projects') return ok(route, [])
    if (pathname === '/api/workflows' && method === 'GET') return ok(route, [{ workflowId: 'wf-x', projectId: 'prj-x', workflowName: 'Batch' }])
    if (pathname === '/api/workflows/wf-x/revisions') return ok(route, [{ workflowRevisionId: 'rev-x', workflowId: 'wf-x',
      revisionNo: 1, status: 'published', publishedAt: now }])
    if (pathname === '/api/workflows/wf-x/revisions/rev-x') return ok(route, { workflowRevisionId: 'rev-x', revisionNo: 1,
      status: 'published', snapshot: { processes: [{ processId: 'node-check', processName: 'Check batch' }], connections: [],
        nodeExecutors: [{ processId: 'node-check', executorId: 'data.transform', executorVersion: '1.0.0', config: {} }] } })
    if (pathname === '/api/flow-runs' && method === 'GET') return ok(route, [run])
    if (pathname === '/api/flow-runs/run-x/steps') return ok(route, [step])
    if (pathname === '/api/flow-runs/run-x/steps/step-check/executor-calls' && method === 'GET') return ok(route, calls)
    if (pathname === '/api/flow-runs/run-x/steps/step-check/executor-calls' && method === 'POST') {
      sentRequestId = (request.postDataJSON() as { requestId: string }).requestId
      calls = [{ callId: 'call-1', requestId: sentRequestId, status: 'FAILED', errorCode: 'CHECK_FAILED',
        errorMessage: 'The batch has no rows.' }]
      Object.assign(step, { status: 'failed', errorCode: 'CHECK_FAILED', errorMessage: 'The batch has no rows.' })
      Object.assign(run, { status: 'failed', endedAt: now })
      return ok(route, calls[0])
    }
    if (pathname === '/api/flow-runs/run-x/result' && searchParams.get('format') === 'yaml') {
      return route.fulfill({ status: 200, contentType: 'application/yaml',
        body: '---\nformat: "flowmat.run-result"\nformatVersion: 1\n' })
    }
    if (pathname === '/api/flow-runs/run-x/result') return ok(route, { format: 'flowmat.run-result', formatVersion: 1,
      reproduction: { flowRunId: 'run-x', workflowRevisionId: 'rev-x' }, run, steps: [step],
      failure: run.status === 'failed' ? failure : null })
    if (method === 'GET' && /\/api\/flow-runs\/run-x\/(events|steps\/[^/]+\/(attempts|lineage))$/.test(pathname)) return ok(route, [])
    if (method === 'GET' && ['/api/items', '/api/production-runs', '/api/work-orders', '/api/boms'].includes(pathname)) return ok(route, [])
    await route.fulfill({ status: 404, contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null, message: `Unmocked ${method} ${pathname}` }) })
  })

  await mockedLogin(page)
  await page.goto('/projects/prj-x/runs?view=flow-runs')
  const executor = page.getByRole('group', { name: 'Executor of step 1' })
  await expect(executor).toContainText('data.transform 1.0.0')
  // An actual run takes no hand report for an executor's step.
  await expect(page.getByRole('textbox', { name: 'Output snapshot for step #1 (JSON)' })).toHaveCount(0)
  await executor.getByRole('button', { name: 'Run step 1' }).click()
  await expect(executor).toContainText('FAILED · CHECK_FAILED · The batch has no rows.')
  expect(typeof sentRequestId).toBe('string')
  const reason = page.getByRole('alert', { name: 'Why the run failed' })
  await expect(reason).toContainText('Check batch · CHECK_FAILED')
  await expect(reason).toContainText('The batch has no rows.')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download result (JSON)' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('flow-run-run-x.json')

  const yamlDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download result (YAML)' }).click()
  const yamlFile = await yamlDownload
  expect(yamlFile.suggestedFilename()).toBe('flow-run-run-x.yaml')
  expect(await readFile(await yamlFile.path(), 'utf8')).toContain('format: "flowmat.run-result"')
})
