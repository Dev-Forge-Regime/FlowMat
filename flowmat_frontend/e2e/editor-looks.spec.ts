import { expect, test, type Locator, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * What the flow editor shows someone new to it, against a mocked API: one click places one node, a process's passport stays
 * off that process, the check result closes, and a plan names no finish while a step's time is missing.
 */
const workflow = { workflowId: 'wf-looks', projectId: 'prj-e2e', workflowName: 'Line', workflowDesc: null, workflowType: 'standard',
  workflowStatus: 'draft' }
const node = (processId: string, processName: string, posX: number, posY: number, nodeType = 'process') => ({ processId,
  projectId: 'prj-e2e', workflowId: 'wf-looks', processName, processType: nodeType, nodeType, processStatus: 'ready',
  colorScheme: 'slate', posX, posY, width: 150, height: 72, processDesc: null, version: 1, versionNonce: 1 })
const bottle = { processIoId: 'fill-out', processId: 'fill', itemId: null, ioName: 'Bottle', direction: 'output', ioType: 'material',
  quantity: 1, unit: 'ea', formula: null, colorScheme: 'sky', requiredYn: 'N', allowShortageYn: 'N', resourceType: 'material' }

/** `times`: the minutes the plan has for each process. */
async function openLine(page: Page, options: { times?: Record<string, number | null>; refuseOnce?: boolean } = {}) {
  const processes = [node('mix', 'Mix', 40, 40), node('proc-store', 'Cold store', 620, 40, 'storage'), node('fill', 'Fill', 620, 420),
    node('pack', 'Pack', 330, 200)]
  let refuse = options.refuseOnce ?? false
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'POST' && pathname === '/api/processes') {
      if (refuse) {
        refuse = false
        return route.fulfill({ status: 409, contentType: 'application/json',
          body: JSON.stringify({ success: false, data: null, message: 'Try again.' }) })
      }
      const body = request.postDataJSON()
      const made = { ...node(`new-${processes.length}`, body.processName, body.posX, body.posY), ...body }
      processes.push(made)
      return ok(route, made)
    }
    if (request.method() === 'POST' && pathname === '/api/workflows/wf-looks/plan-previews') {
      return ok(route, { revisionId: 'rev-1', target: 10, targetUnit: 'ea', feasible: true, buildable: 8, requirements: [], limits: [],
        assumptions: [], basis: { revisionId: 'rev-1', available: {} }, finishAt: '2041-09-12T15:00:00Z',
        nodes: Object.entries(options.times ?? {}).map(([processId, minutes]) =>
          ({ processId, batches: 10, through: null, unit: null, minutes })) })
    }
    if (request.method() !== 'GET') return ok(route, null)
    if (pathname === '/api/workflows/wf-looks/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes, processIos: [bottle], connections: [], annotations: [], currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-looks/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/workflows/wf-looks/validation') return ok(route, { errors: 0, warnings: 0, issues: [] })
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-looks')
  await expect(page.locator('.react-flow__node')).toHaveCount(4, { timeout: 15_000 })
}

/** An empty place on the canvas, `share` of the way down its middle. */
async function emptySpot(page: Page, share: number) {
  const box = (await page.locator('.react-flow__pane').boundingBox())!
  return { x: box.x + box.width * 0.45, y: box.y + box.height * share }
}

async function overlap(one: Locator, other: Locator) {
  const a = (await one.boundingBox())!
  const b = (await other.boundingBox())!
  return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
}

test('one click places one node and hands the pointer back; Shift goes on placing', async ({ page }) => {
  await openLine(page)
  const nodes = page.locator('.react-flow__node')
  const palette = page.locator('.workspace-panel--left')
  // The editor opens with the pointer, so a click on nothing places nothing.
  await expect(page.getByText(/Current tool: Pointer\./)).toBeVisible()
  let spot = await emptySpot(page, 0.35)
  await page.mouse.click(spot.x, spot.y)
  await palette.getByRole('button', { name: 'Process', exact: true }).click()
  await page.mouse.click(spot.x, spot.y)
  await expect(nodes).toHaveCount(5)
  await expect(page.getByText(/Current tool: Pointer\./)).toBeVisible()
  spot = await emptySpot(page, 0.7)
  await page.mouse.click(spot.x, spot.y)
  await expect(page.getByText(/Current tool: Pointer\./)).toBeVisible()
  await expect(nodes).toHaveCount(5)

  await palette.getByRole('button', { name: 'Process', exact: true }).click()
  await page.keyboard.down('Shift')
  for (const [share, count] of [[0.6, 6], [0.75, 7]]) {
    spot = await emptySpot(page, share)
    // A hand moves a little between pressing and letting go.
    await page.mouse.move(spot.x, spot.y)
    await page.mouse.down()
    await page.mouse.move(spot.x + 2, spot.y + 2)
    await page.mouse.up()
    await expect(nodes).toHaveCount(count)
  }
  await page.keyboard.up('Shift')
  await expect(page.getByText(/Current tool: Process\./)).toBeVisible()
})

test('a node that could not be placed leaves its tool in hand', async ({ page }) => {
  await openLine(page, { refuseOnce: true })
  await page.locator('.workspace-panel--left').getByRole('button', { name: 'Process', exact: true }).click()
  const spot = await emptySpot(page, 0.35)
  await page.mouse.click(spot.x, spot.y)
  await expect(page.getByText('Try again.')).toBeVisible()
  await expect(page.getByText(/Current tool: Process\./)).toBeVisible()
  await expect(page.locator('.react-flow__node')).toHaveCount(4)
})

for (const width of [1280, 1440]) {
  test(`a process's passport stays off that process at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await openLine(page)
    const passport = page.getByRole('region').filter({ has: page.getByRole('button', { name: 'Close semantic passport' }) })
    for (const id of ['mix', 'proc-store', 'fill', 'pack']) {
      const process = page.locator(`.react-flow__node[data-id="${id}"]`)
      await process.click({ position: { x: 24, y: 18 } })
      await expect(passport).toBeVisible()
      await expect.poll(() => overlap(passport, process)).toBe(0)
      await expect.poll(() => overlap(passport, page.locator('.react-flow__node-toolbar'))).toBe(0)
      await expect(passport).not.toContainText(id)
      await passport.getByRole('button', { name: 'Close semantic passport' }).click()
    }
  })
}

test('the check result closes', async ({ page }) => {
  await openLine(page)
  const checks = page.getByRole('region', { name: 'Workflow validation' })
  await checks.getByRole('button', { name: 'Check workflow' }).click()
  const close = checks.getByRole('button', { name: 'Close check result' })
  await close.click()
  await expect(close).toHaveCount(0)
})

test('a plan says when it finishes only when every step has a time', async ({ page }) => {
  // The store keeps things and has no time of its own.
  const times: Record<string, number | null> = { mix: 30, 'proc-store': null, fill: null }
  await openLine(page, { times })
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  const panel = page.getByRole('region', { name: 'Plan the flow' })
  await panel.getByLabel('Target').fill('10')
  await panel.getByRole('button', { name: 'Plan', exact: true }).click()
  await expect(panel.getByText('Can make 8 ea now')).toBeVisible()
  await expect(panel.getByText('No finish time: some steps have no time set')).toBeVisible()
  await expect(panel.getByText(/^Finishes /)).toHaveCount(0)

  times.fill = 5
  await panel.getByRole('button', { name: 'Plan', exact: true }).click()
  await expect(panel.getByText(/^Finishes /)).toBeVisible()
  await expect(panel.getByText('No finish time: some steps have no time set')).toHaveCount(0)
})

test('on a phone the choices are as wide as the text fields', async ({ page }) => {
  await openLine(page)
  await page.locator('.react-flow__node[data-id="fill"]').click({ position: { x: 24, y: 18 } })
  await page.setViewportSize({ width: 390, height: 844 })
  const inspector = page.locator('.inspector')
  const width = async (label: string, field: string) => {
    const box = await inspector.locator('label').filter({ has: page.getByText(label, { exact: true }) }).locator(field).first().boundingBox()
    return Math.round(box?.width ?? 0)
  }
  await expect.poll(() => width('Name', 'input')).toBeGreaterThan(300)
  const text = await width('Name', 'input')
  expect(await width('Node Type', 'select')).toBe(text)
  expect(await width('Color', 'select')).toBe(text)
})
