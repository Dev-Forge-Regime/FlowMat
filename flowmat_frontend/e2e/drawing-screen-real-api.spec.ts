import { expect, test, type Browser, type Page } from '@playwright/test'
import { clickTool } from './support/drawingTools'

test.skip(!process.env.REAL_API_E2E, 'Needs the real backend and demo seed')

/**
 * The drawing screen against the real server (ADR-042). What the server answers to a save must read as what was sent:
 * any difference would be taken for someone else's change, and undo would no longer take back the steps before it. So
 * this draws what is most likely to come back differently (long decimals, a layer, a block, a dimension), undoes and
 * redoes all of it, opens it again, and then lets two browsers draw at once.
 */
test('what is drawn is saved as it is, stays undoable, and two people\'s shapes are both kept', async ({ browser }) => {
  test.setTimeout(150_000)
  const first = await signIn(browser)
  const call = async (method: 'get' | 'post' | 'delete', path: string, data?: Record<string, unknown>) => {
    const response = await first.page.request[method](`/api${path}`, { headers: first.headers, data })
    expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBe(true)
    return (await response.json()).data
  }
  const workflow = await call('post', '/workflows', { projectId: 'prj_demo_main', workflowName: `Drawing ${Date.now()}` })
  const workflowId = workflow.workflowId as string
  const stored = () => call('get', `/workflows/${workflowId}/editor-document`) as Promise<Stored>
  let second: Awaited<ReturnType<typeof signIn>> | undefined
  try {
    const page = first.page
    await open(page, workflowId)
    // Zoomed in, a pressed point is a long decimal in the drawing.
    for (let step = 0; step < 3; step++) await clickTool(page, 'Zoom in')

    await clickTool(page, 'Layers')
    await page.getByRole('button', { name: 'Add layer' }).click()
    await clickTool(page, 'Layers')
    await saved(page)

    await clickTool(page, 'Rectangle')
    await press(page, 303, 207)
    await press(page, 437, 311)
    await saved(page)

    await clickTool(page, 'Line')
    for (const point of ['123.456789012,-45.000000007', '@77.700000000003<33.3']) {
      await page.getByLabel('Point or distance').fill(point)
      await page.getByLabel('Point or distance').press('Enter')
    }
    await page.keyboard.press('Escape')
    await saved(page)

    await clickTool(page, 'Linear dimension')
    await press(page, 303, 401)
    await press(page, 437, 401)
    await press(page, 370, 449)
    await saved(page)

    await clickTool(page, 'Insert block')
    await press(page, 601, 259)
    await saved(page)

    await clickTool(page, 'Multiline text')
    await press(page, 603, 401)
    await press(page, 801, 449)
    await page.getByRole('textbox', { name: 'Words' }).fill('원료 구역\n두 번째 줄')
    await page.keyboard.press('Control+Enter')
    await saved(page)

    await clickTool(page, 'Leader')
    await press(page, 603, 561)
    await press(page, 701, 503)
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: 'Note' }).fill('M8\n4 holes')
    await page.keyboard.press('Control+Enter')
    await saved(page)
    await clickTool(page, 'Select')

    await expect.poll(async () => (await stored()).elements.map((element) => element.type).sort())
      .toEqual(['dimension', 'insert', 'leader', 'line', 'rectangle', 'text'])
    const drawn = await stored()
    expect(drawn.units).toBe('mm')
    expect(drawn.layers).toHaveLength(1)
    expect(drawn.blocks).toHaveLength(1)
    // None of the answers read as a change of someone else's.
    await expect(page.getByText('Changes someone else saved were added to your drawing.')).toHaveCount(0)

    // Every step is still there to take back: the six elements, then the layer.
    for (let step = 0; step < 7; step++) await clickTool(page, 'Undo')
    await saved(page)
    await expect.poll(async () => {
      const now = await stored()
      return [now.elements.length, now.layers?.length ?? 0, now.blocks?.length ?? 0]
    }).toEqual([0, 0, 0])
    for (let step = 0; step < 7; step++) await clickTool(page, 'Redo')
    await saved(page)
    await expect.poll(async () => content(await stored())).toEqual(content(drawn))

    // Opened again it is the same drawing, and opening it saves nothing.
    const version = (await stored()).version
    await page.reload()
    await expect(shapes(page).first()).toBeVisible()
    await expect(saveState(page)).toHaveText('Saved')
    expect((await stored()).version).toBe(version)
    expect(content(await stored())).toEqual(content(drawn))

    // A second person opens it; then each draws a shape the other has not seen.
    second = await signIn(browser)
    await open(second.page, workflowId)
    await clickTool(page, 'Circle')
    await press(page, 200, 150)
    await press(page, 240, 150)
    await saved(page)
    await expect.poll(async () => (await stored()).elements.length).toBe(7)

    await clickTool(second.page, 'Polygon')
    await press(second.page, 900, 150)
    await press(second.page, 940, 150)
    await expect(second.page.getByText('Changes someone else saved were added to your drawing.')).toBeVisible()
    await saved(second.page)
    await expect.poll(async () => (await stored()).elements.length).toBe(8)

    // The second person's undo takes back their own shape only.
    await clickTool(second.page, 'Undo')
    await saved(second.page)
    await expect.poll(async () => (await stored()).elements.length).toBe(7)
    expect((await stored()).elements.some((element) => element.type === 'ellipse')).toBe(true)
  } finally {
    await first.page.request.delete(`/api/workflows/${workflowId}`, { headers: first.headers })
    await first.page.context().close()
    await second?.page.context().close()
  }
})

test('a dimension keeps what it follows on the server, and follows after the drawing is opened again', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, headers } = await signIn(browser)
  const made = await page.request.post('/api/workflows', { headers,
    data: { projectId: 'prj_demo_main', workflowName: `Dimensions ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const stored = async () => (await (await page.request.get(`/api/workflows/${workflowId}/editor-document`, { headers }))
    .json()).data as Stored
  const dimension = async () => (await stored()).elements.find((element) => element.type === 'dimension') as unknown as
    { geometry: { from: { x: number }; to: { x: number }; anchors?: Record<string, unknown> } }
  const length = async () => {
    const { geometry } = await dimension()
    return Math.round(geometry.to.x - geometry.from.x)
  }
  try {
    await open(page, workflowId)
    await clickTool(page, 'Rectangle')
    await press(page, 300, 300)
    await press(page, 440, 390)
    await saved(page)
    await clickTool(page, 'Linear dimension')
    await press(page, 300, 300)
    await press(page, 440, 300)
    await press(page, 370, 240)
    await saved(page)
    await expect.poll(async () => (await stored()).elements.length).toBe(2)
    expect(Object.keys((await dimension()).geometry.anchors ?? {}).sort()).toEqual(['from', 'to'])
    const before = await length()
    const kept = content(await stored())

    await page.reload()
    await expect(shapes(page)).toHaveCount(2)
    await saved(page)
    expect(content(await stored())).toEqual(kept)

    const id = (await stored()).elements.find((element) => element.type === 'rectangle')!.id
    const box = (await surface(page).locator(`[data-element-id="${id}"]`).boundingBox())!
    await clickTool(page, 'Select')
    await page.mouse.click(box.x + 1, box.y + box.height / 2)
    await page.mouse.move(box.x + box.width, box.y + box.height)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 1.5, box.y + box.height, { steps: 5 })
    await page.mouse.up()
    await expect.poll(length).toBeGreaterThan(before)
    await saved(page)
    await expect(page.getByText('Changes someone else saved were added to your drawing.')).toHaveCount(0)
  } finally {
    await page.request.delete(`/api/workflows/${workflowId}`, { headers })
    await page.context().close()
  }
})

test('a point, a construction line and a spline are kept by the server as they were drawn', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, headers } = await signIn(browser)
  const made = await page.request.post('/api/workflows', { headers,
    data: { projectId: 'prj_demo_main', workflowName: `Construction ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const stored = async () => (await (await page.request.get(`/api/workflows/${workflowId}/editor-document`, { headers }))
    .json()).data as Stored
  try {
    await open(page, workflowId)
    await clickTool(page, 'Point')
    await press(page, 203, 121)
    await saved(page)
    await clickTool(page, 'Construction line')
    await press(page, 303, 301)
    await press(page, 421, 343)
    await page.keyboard.press('Escape')
    await saved(page)
    await clickTool(page, 'Spline')
    await press(page, 501, 303)
    await press(page, 563, 207)
    await press(page, 619, 301)
    await page.keyboard.press('Enter')
    await saved(page)
    await expect.poll(async () => (await stored()).elements.map((element) => element.type).sort())
      .toEqual(['point', 'polyline', 'xline'])
    const drawn = await stored()
    expect(drawn.elements.find((element) => element.type === 'polyline')).toHaveProperty('geometry.spline.fit')
    await expect(page.getByText('Changes someone else saved were added to your drawing.')).toHaveCount(0)

    await page.reload()
    await expect(shapes(page)).toHaveCount(3)
    await saved(page)
    expect((await stored()).version).toBe(drawn.version)
    expect(content(await stored())).toEqual(content(drawn))
  } finally {
    await page.request.delete(`/api/workflows/${workflowId}`, { headers })
    await page.context().close()
  }
})

test('a table and its cell text are kept by the server as they were written', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, headers } = await signIn(browser)
  const made = await page.request.post('/api/workflows', { headers,
    data: { projectId: 'prj_demo_main', workflowName: `Table ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const stored = async () => (await (await page.request.get(`/api/workflows/${workflowId}/editor-document`, { headers }))
    .json()).data as Stored
  try {
    await open(page, workflowId)
    await clickTool(page, 'Table')
    await press(page, 303, 251)
    await saved(page)
    await clickTool(page, 'Select')
    const box = (await shapes(page).first().boundingBox())!
    await page.mouse.click(box.x + 1, box.y + box.height / 6)
    await page.getByLabel('Cell text').fill('부품표\n두 줄')
    await page.getByRole('button', { name: 'Apply' }).click()
    await saved(page)
    await expect.poll(async () => JSON.stringify((await stored()).elements)).toContain('부품표')
    const written = await stored()
    await expect(page.getByText('Changes someone else saved were added to your drawing.')).toHaveCount(0)

    await page.reload()
    await expect(shapes(page).first()).toContainText('부품표')
    await saved(page)
    expect((await stored()).version).toBe(written.version)
    expect(content(await stored())).toEqual(content(written))
  } finally {
    await page.request.delete(`/api/workflows/${workflowId}`, { headers })
    await page.context().close()
  }
})

// The server keeps dimension styles, and what names them, as fields it does not know.
test('a dimension style and the dimension put in it are kept by the server', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, headers } = await signIn(browser)
  const made = await page.request.post('/api/workflows', { headers,
    data: { projectId: 'prj_demo_main', workflowName: `Style ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const stored = async () => (await (await page.request.get(`/api/workflows/${workflowId}/editor-document`, { headers }))
    .json()).data as Stored
  try {
    await open(page, workflowId)
    await clickTool(page, 'Aligned dimension')
    await press(page, 203, 301)
    await press(page, 411, 301)
    await press(page, 300, 240)
    await saved(page)
    await clickTool(page, 'Select')
    await clickTool(page, 'Dimension styles')
    const panel = page.getByRole('group', { name: 'Dimension styles' })
    await panel.getByLabel('Name').fill('Plan')
    await panel.getByLabel('Text height on paper (mm)').fill('5')
    // A length factor makes the drawing one that older screens must not open.
    await panel.getByLabel('Measured value times').fill('0.5')
    await panel.getByRole('button', { name: 'Save style' }).click()
    await saved(page)
    await shapes(page).first().locator('text').click()
    await panel.getByRole('button', { name: 'Apply to selection' }).click()
    await saved(page)
    await expect.poll(async () => (await stored()).elements[0].geometry).toHaveProperty('styleId')
    const written = await stored()
    expect(written.dimensionStyles).toEqual([expect.objectContaining({ name: 'Plan', textHeight: 5, factor: 0.5 })])
    expect(written.schemaVersion).toBe(6)
    expect(written.elements[0].geometry).toMatchObject({ styleId: (written.dimensionStyles![0] as { id: string }).id })
    await expect(page.getByText('Changes someone else saved were added to your drawing.')).toHaveCount(0)

    await page.reload()
    await expect(shapes(page)).toHaveCount(1)
    await saved(page)
    expect((await stored()).version).toBe(written.version)
    expect(content(await stored())).toEqual(content(written))
  } finally {
    await page.request.delete(`/api/workflows/${workflowId}`, { headers })
    await page.context().close()
  }
})

test('stored layouts stay through a full save from the drawing screen', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, headers } = await signIn(browser)
  const made = await page.request.post('/api/workflows', { headers,
    data: { projectId: 'prj_demo_main', workflowName: `Layout ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const address = `/api/workflows/${workflowId}/editor-document`
  const stored = async () => (await (await page.request.get(address, { headers })).json()).data as Stored
  const layouts = [{ id: 'layout-1', name: 'Plan', paper: 'A3', landscape: true,
    viewports: [{ id: 'v1', x: 10, y: 10, width: 200, height: 150, center: { x: 0, y: 0 }, scale: 50 }], elements: [] }]
  try {
    const put = await page.request.put(address, { headers,
      data: { expectedVersion: 0, schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, elements: [], layouts } })
    expect(put.ok()).toBe(true)

    await open(page, workflowId)
    await page.getByRole('combobox', { name: 'Units' }).selectOption('cm')
    await saved(page)
    await expect.poll(async () => (await stored()).units).toBe('cm')
    expect((await stored()).layouts).toEqual(layouts)
  } finally {
    await page.request.delete(`/api/workflows/${workflowId}`, { headers })
    await page.context().close()
  }
})

test('a layout made and drawn on is kept by the server and there when opened again', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, headers } = await signIn(browser)
  const made = await page.request.post('/api/workflows', { headers,
    data: { projectId: 'prj_demo_main', workflowName: `Sheet ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const stored = async () => (await (await page.request.get(`/api/workflows/${workflowId}/editor-document`, { headers }))
    .json()).data as Stored
  type Sheet = { elements: unknown[]; viewports: unknown[] }
  try {
    await open(page, workflowId)
    await page.getByRole('button', { name: 'New layout' }).click()
    await saved(page)
    await page.getByRole('button', { name: 'Draw on the paper' }).click()
    await clickTool(page, 'Rectangle')
    // The paper's drawing is the one in use, after the model's.
    const paper = page.locator('.drawing-page .flowmat-editor-surface').last()
    const box = (await paper.boundingBox())!
    await page.mouse.click(box.x + box.width / 4, box.y + box.height / 4)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await saved(page)
    await expect.poll(async () => ((await stored()).layouts as Sheet[] | undefined)?.[0].elements.length).toBe(1)
    const written = await stored()
    await expect(page.getByText('Changes someone else saved were added to your drawing.')).toHaveCount(0)

    await page.reload()
    await page.getByRole('tab', { name: 'Layout1' }).click()
    await saved(page)
    expect((await stored()).version).toBe(written.version)
    expect((await stored()).layouts).toEqual(written.layouts)
  } finally {
    await page.request.delete(`/api/workflows/${workflowId}`, { headers })
    await page.context().close()
  }
})

test('an ellipse and an elliptical arc are kept by the server as they were drawn', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, headers } = await signIn(browser)
  const made = await page.request.post('/api/workflows', { headers,
    data: { projectId: 'prj_demo_main', workflowName: `Ellipse ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const stored = async () => (await (await page.request.get(`/api/workflows/${workflowId}/editor-document`, { headers }))
    .json()).data as Stored
  const types = async () => (await stored()).elements.map((element) => element.type)
  try {
    await open(page, workflowId)
    await clickTool(page, 'Ellipse')
    await press(page, 203, 301)
    await press(page, 411, 301)
    await press(page, 307, 247)
    await saved(page)
    await expect.poll(types).toEqual(['ellipse'])
    // The same tool, for a part of one: its axis, its half width, and where it starts and ends.
    await page.getByRole('button', { name: 'Arc (a)' }).click()
    await press(page, 503, 301)
    await press(page, 711, 301)
    await press(page, 607, 247)
    await press(page, 711, 301)
    await press(page, 607, 247)
    await saved(page)
    await expect.poll(types).toEqual(['ellipse', 'polyline'])
    const written = await stored()

    await page.reload()
    await expect(shapes(page)).toHaveCount(2)
    await saved(page)
    expect((await stored()).version).toBe(written.version)
    expect(content(await stored())).toEqual(content(written))
  } finally {
    await page.request.delete(`/api/workflows/${workflowId}`, { headers })
    await page.context().close()
  }
})

test('what someone else saves appears while the drawing is open, once no tool is in use', async ({ browser }) => {
  test.setTimeout(90_000)
  const first = await signIn(browser)
  const second = await signIn(browser)
  const made = await first.page.request.post('/api/workflows', { headers: first.headers,
    data: { projectId: 'prj_demo_main', workflowName: `Live ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const version = async () => ((await (await first.page.request.get(`/api/workflows/${workflowId}/editor-document`,
    { headers: first.headers })).json()).data as Stored).version
  const draw = async (page: Page, x: number) => {
    await clickTool(page, 'Rectangle')
    await press(page, x, 200)
    await press(page, x + 100, 270)
    await clickTool(page, 'Select')
    await saved(page)
  }
  try {
    await open(first.page, workflowId)
    await open(second.page, workflowId)

    await draw(second.page, 200)
    await expect(shapes(first.page)).toHaveCount(1)
    await expect(first.page.getByText('Changes someone else saved were added to your drawing.')).toBeVisible()
    const after = await version()

    // With a tool chosen, the drawing under it stays as it is until the person is back on Select.
    await clickTool(first.page, 'Line')
    await draw(second.page, 400)
    await first.page.waitForTimeout(1500)
    await expect(shapes(first.page)).toHaveCount(1)
    await clickTool(first.page, 'Select')
    await expect(shapes(first.page)).toHaveCount(2)
    await saved(first.page)
    // Showing it saved nothing: only the second person's shape moved the version on.
    expect(await version()).toBe(after + 1)

    // My undo takes back my own shape, not the two that arrived.
    await draw(first.page, 600)
    await expect(shapes(second.page)).toHaveCount(3)
    await clickTool(first.page, 'Undo')
    await saved(first.page)
    await expect(shapes(first.page)).toHaveCount(2)
    await expect(shapes(second.page)).toHaveCount(2)
  } finally {
    await first.page.request.delete(`/api/workflows/${workflowId}`, { headers: first.headers })
    await first.page.context().close()
    await second.page.context().close()
  }
})

test('what was saved while the connection was down appears when it comes back', async ({ browser }) => {
  test.setTimeout(90_000)
  const first = await signIn(browser)
  const second = await signIn(browser)
  const made = await first.page.request.post('/api/workflows', { headers: first.headers,
    data: { projectId: 'prj_demo_main', workflowName: `Reconnect ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  // The first person's channel goes through here, so it can be cut.
  let down = false
  const open_: Array<{ close(): Promise<void> }> = []
  await first.page.routeWebSocket(/\/api\/ws\//, (socket) => {
    if (down) {
      void socket.close()
      return
    }
    socket.connectToServer()
    open_.push(socket)
  })
  try {
    await open(first.page, workflowId)
    await open(second.page, workflowId)
    await expect.poll(() => open_.length).toBeGreaterThan(0)
    down = true
    await Promise.all(open_.splice(0).map((socket) => socket.close()))
    await clickTool(second.page, 'Rectangle')
    await press(second.page, 200, 200)
    await press(second.page, 300, 270)
    await saved(second.page)
    await first.page.waitForTimeout(1000)
    await expect(shapes(first.page)).toHaveCount(0)
    down = false
    await expect(shapes(first.page)).toHaveCount(1, { timeout: 20_000 })
    await saved(first.page)
  } finally {
    await first.page.request.delete(`/api/workflows/${workflowId}`, { headers: first.headers })
    await first.page.context().close()
    await second.page.context().close()
  }
})

interface Stored { version: number; units?: string; layers?: unknown[]; blocks?: unknown[]; dimensionStyles?: unknown[]; layouts?: unknown[]; schemaVersion?: number
  elements: Array<Record<string, unknown> & { id: string; type: string }> }

/** What the drawing holds, without the versions saving moves on. */
function content({ units, layers, blocks, dimensionStyles, elements }: Stored) {
  return { units, layers, blocks, dimensionStyles, elements: elements
    .map(({ version: _version, versionNonce: _nonce, ...element }) => element)
    .sort((a, b) => String(a.id).localeCompare(String(b.id))) }
}

const surface = (page: Page) => page.locator('.drawing-page .flowmat-editor-surface')
const shapes = (page: Page) => surface(page).locator('[data-element-id]')
const saveState = (page: Page) => page.getByRole('status', { name: 'Save state' })
const saved = (page: Page) => expect(saveState(page)).toHaveText('Saved')

async function press(page: Page, x: number, y: number) {
  const box = (await surface(page).boundingBox())!
  await page.mouse.click(box.x + x, box.y + y)
}

async function open(page: Page, workflowId: string) {
  await page.goto(`/projects/prj_demo_main/workflows/${workflowId}/drawing`)
  await expect(surface(page)).toBeVisible()
}

/** A new browser signed in as the demo owner. */
async function signIn(browser: Browser): Promise<{ page: Page; headers: Record<string, string> }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto('/')
  await page.locator('input').nth(0).fill('demo-owner')
  await page.locator('input').nth(1).fill('demo1234')
  const loginResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/login')
  await page.getByRole('button', { name: 'Log in' }).click()
  const login = await loginResponse
  expect(login.ok()).toBe(true)
  await page.waitForLoadState('networkidle')
  return { page, headers: { Authorization: `Bearer ${(await login.json()).data.accessToken as string}` } }
}

test('a wipeout, diameter and ordinate dimensions, a tolerance and a balloon leader are stored as version 7 and reopen as they were', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, headers } = await signIn(browser)
  const made = await page.request.post('/api/workflows', { headers,
    data: { projectId: 'prj_demo_main', workflowName: `Version seven ${Date.now()}` } })
  expect(made.ok()).toBe(true)
  const workflowId = (await made.json()).data.workflowId as string
  const stored = async () => (await (await page.request.get(`/api/workflows/${workflowId}/editor-document`, { headers }))
    .json()).data as Stored & { schemaVersion: number }
  const types = async () => (await stored()).elements.map((element) => element.type).sort()
  try {
    await open(page, workflowId)
    await clickTool(page, 'Circle')
    await press(page, 250, 250)
    await press(page, 310, 250)
    await clickTool(page, 'Wipeout')
    await press(page, 500, 150)
    await press(page, 620, 150)
    await press(page, 620, 240)
    await page.keyboard.press('Enter')
    await clickTool(page, 'Diameter')
    await press(page, 310, 250)
    await press(page, 370, 190)
    await clickTool(page, 'Ordinate')
    await press(page, 500, 320)
    await press(page, 500, 420)
    await saved(page)
    await expect.poll(types).toEqual(['dimension', 'dimension', 'ellipse', 'wipeout'])

    await clickTool(page, 'Select')
    await clickTool(page, 'Dimension styles')
    const panel = page.getByRole('group', { name: 'Dimension styles' })
    await panel.getByLabel('Name').fill('Fit')
    await panel.getByLabel('Tolerance +').fill('0.2')
    await panel.getByLabel('Tolerance −').fill('0.1')
    await panel.getByRole('button', { name: 'Save style' }).click()
    const diameter = shapes(page).locator('text').filter({ hasText: '⌀' })
    await diameter.first().click()
    await panel.getByRole('button', { name: 'Apply to selection' }).click()
    await expect.poll(async () => JSON.stringify((await stored()).elements)).toContain('"tolerance"')
    await clickTool(page, 'Leader')
    await press(page, 700, 400)
    await press(page, 800, 330)
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: 'Note' }).fill('7')
    await page.keyboard.press('Control+Enter')
    await clickTool(page, 'Select')
    await saved(page)
    await shapes(page).locator('text').filter({ hasText: /^7$/ }).click()
    await page.getByRole('checkbox', { name: 'Balloon' }).check()
    await page.getByRole('button', { name: 'Apply', exact: true }).click()
    await page.getByRole('button', { name: 'Add line' }).click()
    await press(page, 700, 470)
    await press(page, 700, 540)
    await page.keyboard.press('Enter')
    await expect.poll(async () => ((await stored()).elements.find((element) => element.type === 'leader') as unknown as
      { geometry: { branches?: unknown[] } }).geometry.branches?.length).toBe(2)
    await saved(page)
    const drawn = await stored()
    expect(drawn.schemaVersion).toBe(7)

    await page.reload()
    await expect(shapes(page)).toHaveCount(5)
    await expect(saveState(page)).toHaveText('Saved')
    expect((await stored()).version).toBe(drawn.version)
    expect(content(await stored())).toEqual(content(drawn))
  } finally {
    await page.request.delete(`/api/workflows/${workflowId}`, { headers })
    await page.context().close()
  }
})
