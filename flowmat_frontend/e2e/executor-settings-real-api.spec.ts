import { expect, test, type APIResponse } from '@playwright/test'

test.skip(!process.env.REAL_API_E2E, 'Needs the real backend and demo login')
test.use({ viewport: { width: 1920, height: 1080 }, trace: 'off' })

// ADR-096 against the real server: a signal pack node's window goes from 5 to 3 on the screen, and the next published
// revision answers differently while the one published before answers as it did.
const SQUARE_WAVE = [0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1]

async function data(response: APIResponse) {
  expect(response.ok(), `${response.url()} returned ${response.status()}`).toBe(true)
  return (await response.json()).data
}

test('changing a pack node window on the screen changes the next revision only', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/')
  await page.locator('input').nth(0).fill('demo-owner')
  await page.locator('input[type="password"]').fill('demo1234')
  const login = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/login')
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  const headers = { Authorization: `Bearer ${(await (await login).json()).data.accessToken}` }
  const post = async (path: string, body?: unknown) => data(await page.request.post(`/api${path}`, { headers, data: body }))
  const get = async (path: string) => data(await page.request.get(`/api${path}`, { headers }))

  const projectId = (await post('/projects', { projectName: `Executor settings ${Date.now()}`, ownerId: 'demo-owner' })).projectId as string
  try {
    // Process flows only (ADR-059): a signal pack's ports name no items.
    await data(await page.request.put(`/api/projects/${projectId}/edition`, { headers,
      data: { erp: false, mes: false, flow: true, expectedVersion: 0 } }))
    const workflowId = (await post('/workflows', { projectId, workflowName: 'Smoothing' })).workflowId as string
    const add = (nodeTypeId: string, posX: number) => post(`/workflows/${workflowId}/pack-nodes`,
      { packId: 'signal-processing', nodeTypeId, posX, posY: 160 })
    const read = await add('read-signal', 120)
    const smooth = await add('smooth-signal', 480)
    const port = (node: { ports: { processIoId: string; direction: string }[] }, direction: string) =>
      node.ports.find((one) => one.direction === direction)!.processIoId
    await post('/process-connections', { workflowId, fromProcessId: read.process.processId, fromIoId: port(read, 'output'),
      toProcessId: smooth.process.processId, toIoId: port(smooth, 'input') })

    const publish = async () => (await post(`/workflows/${workflowId}/revisions`)).workflowRevisionId as string
    const smoothedCount = async (workflowRevisionId: string) => {
      const runId = (await post('/flow-runs/graph', { workflowId, workflowRevisionId, runType: 'actual',
        inputPayload: { attrs: { samples: SQUARE_WAVE, sampleRateHz: 100 } } })).flowRunId as string
      for (const index of [0, 1]) {
        const stepId = (await get(`/flow-runs/${runId}/steps`))[index].stepId as string
        await post(`/flow-runs/${runId}/steps/${stepId}/executor-calls`, { requestId: crypto.randomUUID() })
      }
      return (await get(`/flow-runs/${runId}/steps`))[1].outputSnapshot.attrs.count as number
    }
    const before = await publish()
    expect(await smoothedCount(before)).toBe(12)

    await page.goto(`/projects/${projectId}/workflows/${workflowId}`)
    await page.locator(`.react-flow__node[data-id="${smooth.process.processId}"]`).click()
    const panel = page.getByRole('region', { name: 'Executor settings', exact: true })
    await panel.getByRole('button', { name: 'Change settings' }).click()
    await panel.getByLabel('Window (samples)').fill('3')
    await panel.getByRole('button', { name: 'Save settings' }).click()
    await expect(panel.getByRole('status')).toBeVisible()

    expect(await smoothedCount(await publish())).toBe(14)
    expect(await smoothedCount(before)).toBe(12)
  } finally {
    await page.request.delete(`/api/projects/${projectId}`, { headers })
  }
})
