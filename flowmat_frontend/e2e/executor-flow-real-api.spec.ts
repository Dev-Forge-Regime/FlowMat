import { expect, test, type Page, type Response } from '@playwright/test'
import { home } from './support/home'

test.skip(!process.env.REAL_API_E2E, 'Needs the real backend and demo login')
test.use({ viewport: { width: 1920, height: 1080 }, trace: 'off', acceptDownloads: true })

// ADR-079 decision 2, "범용성은 증명한 만큼만": a non-manufacturing flow made from the software and data pack (ADR-083), in a
// project with ERP and MES off (ADR-059), drawn, saved, published, run through its executors (ADR-082), failed with a
// reason, and its result downloaded as JSON (docs/domain/run-result-export.md), all from the product's screens.

function posted(page: Page, path: string | RegExp) {
  return page.waitForResponse((response) => response.request().method() === 'POST'
    && (typeof path === 'string' ? new URL(response.url()).pathname === `/api${path}` : path.test(new URL(response.url()).pathname)))
}
async function data(response: Response) {
  expect(response.ok(), `UI request returned ${response.status()}`).toBe(true)
  const envelope = await response.json()
  expect(envelope.success).toBe(true)
  return envelope.data
}

test('a software and data flow goes from drawing to a downloaded result without ERP or MES', async ({ page }) => {
  test.setTimeout(180_000)
  page.setDefaultTimeout(15_000)
  let projectId = ''
  let workflowId = ''
  let token = ''
  try {
    await test.step('log in and make a project with its first workflow', async () => {
      await page.goto('/')
      await page.locator('input').nth(0).fill('demo-owner')
      await page.locator('input[type="password"]').fill('demo1234')
      const login = posted(page, '/auth/login')
      await page.getByRole('button', { name: 'Log in', exact: true }).click()
      token = (await data(await login)).accessToken
      const form = page.locator('form').filter({ has: page.getByPlaceholder(home.projectName, { exact: true }) })
      await form.getByPlaceholder(home.projectName, { exact: true }).fill(`Pack flow ${Date.now()}`)
      const created = posted(page, '/projects')
      const firstWorkflow = posted(page, '/workflows')
      await form.getByRole('button', { name: home.create, exact: true }).click()
      projectId = (await data(await created)).projectId
      workflowId = (await data(await firstWorkflow)).workflowId
    })

    await test.step('turn ERP and MES off: process flows only', async () => {
      await page.goto(`/projects/${projectId}/settings`)
      const edition = page.getByRole('region', { name: 'Edition' })
      await edition.getByRole('checkbox', { name: /^ERP/ }).uncheck()
      await edition.getByRole('checkbox', { name: /^MES/ }).uncheck()
      const saved = page.waitForResponse((response) => response.request().method() === 'PUT'
        && new URL(response.url()).pathname === `/api/projects/${projectId}/edition`)
      await edition.getByRole('button', { name: 'Save edition', exact: true }).click()
      const choice = await data(await saved)
      expect(choice).toMatchObject({ erp: false, mes: false, flow: true })
    })

    const nodes: { processId: string; input?: string; output?: string }[] = []
    await test.step('draw: three nodes from the software and data pack', async () => {
      await page.goto(`/projects/${projectId}/workflows/${workflowId}`)
      await expect(page.locator('.react-flow__pane')).toBeVisible()
      const packs = page.getByRole('region', { name: 'Domain packs' })
      await packs.getByText('Domain packs', { exact: true }).click()
      for (const title of ['Read batch', 'Check batch', 'Store dataset']) {
        const added = posted(page, `/workflows/${workflowId}/pack-nodes`)
        await packs.getByRole('button', { name: `Add ${title}`, exact: true }).click()
        const node = await data(await added)
        const ports = node.ports as { processIoId: string; direction: string }[]
        nodes.push({ processId: node.process.processId,
          input: ports.find((port) => port.direction === 'input')?.processIoId,
          output: ports.find((port) => port.direction === 'output')?.processIoId })
        await expect(page.locator(`.react-flow__node[data-id="${node.process.processId}"]`)).toContainText(title)
      }
    })

    await test.step('connect output to input and check the workflow', async () => {
      // Lay the nodes out in a row, as saved positions, before dragging between their handles.
      const moved = nodes.map((node) => page.waitForResponse((response) => response.request().method() === 'PUT'
        && new URL(response.url()).pathname === `/api/processes/${node.processId}`))
      await page.getByRole('button', { name: 'Layout LR', exact: true }).click()
      for (const response of await Promise.all(moved)) await data(response)
      await page.getByRole('tab', { name: 'View', exact: true }).click()
      await page.getByRole('button', { name: 'Fit View', exact: true }).click()
      await page.getByRole('tab', { name: 'Home', exact: true }).click()
      await page.locator('.workspace-panel--left').getByRole('button', { name: 'Pointer', exact: true }).click()
      for (const [from, to] of [[nodes[0].output!, nodes[1].input!], [nodes[1].output!, nodes[2].input!]]) {
        const source = page.locator(`.react-flow__handle.source[data-handleid="${from}"]`)
        const target = page.locator(`.react-flow__handle.target[data-handleid="${to}"]`)
        // Fit View moves the camera for a moment; measure the handles only once they stop moving.
        const settled = async () => {
          let last = ''
          await expect.poll(async () => {
            const now = JSON.stringify([await source.boundingBox(), await target.boundingBox()])
            const same = now === last
            last = now
            return same
          }, { intervals: [150, 150, 250, 250, 500] }).toBe(true)
        }
        await settled()
        const a = await source.boundingBox(), b = await target.boundingBox()
        expect(a).not.toBeNull(); expect(b).not.toBeNull()
        const added = posted(page, '/process-connections')
        await page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2)
        await page.mouse.down()
        await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2, { steps: 20 })
        await page.mouse.up()
        await data(await added)
      }
      await expect(page.locator('.react-flow__edge')).toHaveCount(2)
      await page.getByRole('button', { name: 'Check workflow', exact: true }).click()
      await expect(page.getByText(/^0 errors, /)).toBeVisible()
    })

    const step = (number: number) => page.getByRole('group', { name: `Executor of step ${number}`, exact: true })
    const startRun = async (input: string) => {
      await page.getByRole('combobox', { name: 'Published revision', exact: true }).selectOption({ label: 'v1' })
      await page.getByRole('combobox', { name: 'Run type', exact: true }).selectOption('actual')
      await page.getByRole('combobox', { name: 'Execution mode', exact: true }).selectOption('graph')
      await page.getByRole('textbox', { name: /^Run input/ }).fill(input)
      const started = posted(page, '/flow-runs/graph')
      await page.getByRole('button', { name: 'Start Flow Run', exact: true }).click()
      return (await data(await started)).flowRunId as string
    }
    const runStep = async (number: number) => {
      const called = posted(page, /\/api\/flow-runs\/[^/]+\/steps\/[^/]+\/executor-calls$/)
      await step(number).getByRole('button', { name: `Run step ${number}`, exact: true }).click()
      return data(await called)
    }
    const download = async () => {
      const file = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Download result (JSON)', exact: true }).click()
      const saved = await file
      const path = await saved.path()
      const { readFile } = await import('node:fs/promises')
      return { name: saved.suggestedFilename(), json: JSON.parse(await readFile(path!, 'utf8')) }
    }

    let finishedRun = ''
    await test.step('publish and run every step through its executor, then finish', async () => {
      await page.goto(`/projects/${projectId}/runs?workflowId=${workflowId}`)
      const published = posted(page, `/workflows/${workflowId}/revisions`)
      await page.getByRole('button', { name: 'Publish current workflow', exact: true }).click()
      await data(await published)
      await page.getByRole('tab', { name: 'Flow executions', exact: true }).click()
      finishedRun = await startRun('{"attrs":{"rows":3,"source":"in.csv"}}')
      for (const number of [1, 2, 3]) {
        expect((await runStep(number)).status).toBe('SUCCEEDED')
        await expect(step(number)).toContainText('SUCCEEDED')
      }
      await page.getByRole('button', { name: 'Finish Flow Run', exact: true }).click()
      await expect(page.getByRole('combobox', { name: 'Flow Run', exact: true })).toContainText('finished')
    })

    await test.step('download the result with what reproduces it', async () => {
      const { name, json } = await download()
      expect(name).toBe(`flow-run-${finishedRun}.json`)
      expect(json.format).toBe('flowmat.run-result')
      expect(json.reproduction.flowRunId).toBe(finishedRun)
      expect(json.reproduction.revisionNo).toBe(1)
      expect(json.reproduction.domainPacks).toEqual([{ packId: 'software-data', version: '0.1.0' }])
      expect(json.reproduction.executors).toHaveLength(3)
      expect(json.run.status).toBe('finished')
      expect(json.steps.map((one: { nodeName: string }) => one.nodeName)).toEqual(['Read batch', 'Check batch', 'Store dataset'])
      expect(json.steps[2].output.attrs.stored).toBe(3)
      expect(json.failure).toBeNull()
    })

    await test.step('an empty batch fails at the check, and the screen and the file say why', async () => {
      const failedRun = await startRun('{"attrs":{"rows":0,"source":"empty.csv"}}')
      expect((await runStep(1)).status).toBe('SUCCEEDED')
      const checked = await runStep(2)
      expect(checked).toMatchObject({ status: 'FAILED', errorCode: 'CHECK_FAILED', errorMessage: 'The batch has no rows.' })
      const reason = page.getByRole('alert', { name: 'Why the run failed' })
      await expect(reason).toContainText('Check batch · CHECK_FAILED')
      await expect(reason).toContainText('The batch has no rows.')
      await expect(page.getByRole('combobox', { name: 'Flow Run', exact: true })).toContainText('failed')
      const { json } = await download()
      expect(json.reproduction.flowRunId).toBe(failedRun)
      expect(json.failure).toMatchObject({ errorCode: 'CHECK_FAILED', errorMessage: 'The batch has no rows.', nodeName: 'Check batch' })
    })

    await test.step('no manufacturing record was made, and MES stays off', async () => {
      const headers = { Authorization: `Bearer ${token}` }
      const items = await page.request.get(`/api/items?projectId=${projectId}`, { headers })
      expect(items.ok()).toBe(true)
      expect((await items.json()).data).toEqual([])
      const workOrders = await page.request.get(`/api/work-orders?projectId=${projectId}`, { headers })
      expect(workOrders.status()).toBe(403)
    })
  } finally {
    if (projectId && token) await test.step('delete only the project made by this test', async () => {
      const removed = await page.request.delete(`/api/projects/${projectId}`, { headers: { Authorization: `Bearer ${token}` } })
      expect(removed.ok(), `Project cleanup returned ${removed.status()}`).toBe(true)
    })
  }
})
