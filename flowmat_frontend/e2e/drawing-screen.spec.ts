import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { onAsk, onceAsk } from './support/ask'
import { clickTool, tool, toolbarField } from './support/drawingTools'

/**
 * The drawing screen against a mocked API that keeps the drawing as the server would (element versions, 409): drawing
 * and opening it again, hiding a layer, placing a symbol, someone else's change to the same shape, and reading only.
 */
const workflow = { workflowId: 'wf-draw', projectId: 'prj-e2e', workflowName: 'Press line', workflowDesc: null,
  workflowType: 'standard', workflowStatus: 'draft' }
const ADDRESS = '/projects/prj-e2e/workflows/wf-draw/drawing'

test.use({ viewport: { width: 1440, height: 900 } })

type Element = Record<string, unknown> & { id: string; type: string; version: number }
interface Drawing { version: number; elements: Element[]; units?: string; layers?: Array<Record<string, unknown>>
  blocks?: Array<{ name: string }>; [key: string]: unknown }

const rectangle: Element = { id: 'shape-1', type: 'rectangle', x: 200, y: 120, width: 160, height: 100, rotation: 0,
  opacity: 1, parentId: null, locked: false, hidden: false, order: 1, geometry: { cornerRadius: 0 },
  style: { fill: 'none', stroke: '#111827', strokeWidth: 2, strokeStyle: 'solid', opacity: 1 }, version: 1, versionNonce: 1 }

async function serve(page: Page, { elements = [] as Element[], role = 'owner', processes = [] as unknown[] } = {}) {
  const server = {
    drawing: { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: elements.length + 1, version: 1,
      versionNonce: 1, elements: structuredClone(elements) } as Drawing,
    writes: [] as string[],
    /** Set to answer reading the drawing with this instead, as to someone who may no longer see it. */
    refusing: null as number | null,
  }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    const method = request.method()
    if (await answerAuth(route, pathname)) return
    const refuse = (status: number, message: string) => route.fulfill({ status, contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null, message }) })
    const base = '/api/workflows/wf-draw/editor-document'
    if (pathname === base && method === 'GET') {
      return server.refusing ? refuse(server.refusing, 'You can no longer see this drawing.') : ok(route, server.drawing)
    }
    if (pathname === base && method === 'PUT') {
      server.writes.push('PUT')
      const { expectedVersion, elements: sent, ...rest } = request.postDataJSON()
      if (expectedVersion !== server.drawing.version) return refuse(409, 'The drawing was changed by someone else.')
      server.drawing = { ...rest, version: server.drawing.version + 1, versionNonce: 1,
        elements: (sent as Element[]).map((element) => ({ ...element,
          version: (server.drawing.elements.find((one) => one.id === element.id)?.version ?? 0) + 1, versionNonce: 1 })) }
      return ok(route, server.drawing)
    }
    if (pathname === `${base}/elements` && method === 'PATCH') {
      server.writes.push('PATCH')
      const changes = request.postDataJSON().changes as Array<{ element?: Element; deleteId?: string; baseVersion?: number }>
      for (const change of changes) {
        const id = change.element?.id ?? change.deleteId
        const now = server.drawing.elements.find((element) => element.id === id)
        if (change.deleteId ? now && now.version !== change.baseVersion : now?.version !== change.baseVersion) {
          return refuse(409, `${id} was changed by someone else.`)
        }
      }
      for (const change of changes) {
        const id = change.element?.id ?? change.deleteId
        const version = server.drawing.elements.find((element) => element.id === id)?.version ?? 0
        const rest = server.drawing.elements.filter((element) => element.id !== id)
        server.drawing = { ...server.drawing, elements: change.element
          ? [...rest, { ...change.element, version: version + 1, versionNonce: 1 }] : rest }
      }
      server.drawing.version += 1
      return ok(route, server.drawing)
    }
    if (method !== 'GET') return refuse(404, `Unmocked ${method} ${pathname}`)
    if (pathname === '/api/workflows/wf-draw/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes, processIos: [], connections: [], annotations: [],
        currentUserRole: role })
    }
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(ADDRESS)
  await expect(surface(page)).toBeVisible({ timeout: 15_000 })
  return server
}

// While drawing on a layout's paper there are two: the model's, out of sight, and the paper's after it.
const surface = (page: Page) => page.locator('.drawing-page .flowmat-editor-surface').last()
const shapes = (page: Page) => surface(page).locator('[data-element-id]')
const saveState = (page: Page) => page.getByRole('status', { name: 'Save state' })

/** Answers the next question; what it returns waits until it was answered, and gives what was asked. */
async function answerNext(page: Page, how: 'accept' | 'dismiss') {
  let done: (message: string) => void = () => {}
  const answered = new Promise<string>((resolve) => { done = resolve })
  await onceAsk(page, async (asked) => {
    await asked[how]()
    done(asked.message())
  })
  return { answered }
}

/**
 * Waits until the drawing stands still. Choosing a shape or a tool can add a line beside the drawing, and until the
 * drawing is fitted to its new height every shape is a few pixels off, so a press aimed at a corner misses it.
 */
async function still(page: Page) {
  await surface(page).evaluate((svg) => new Promise<void>((resolve) => {
    let before = ''
    let frames = 0
    const look = () => {
      const now = [svg, ...svg.querySelectorAll('[data-element-id]')].map((one) => {
        const box = one.getBoundingClientRect()
        return [box.x, box.y, box.width, box.height].map(Math.round).join()
      }).join(' ')
      frames = now === before ? frames + 1 : 0
      before = now
      if (frames === 6) resolve()
      else requestAnimationFrame(look)
    }
    look()
  }))
}

async function press(page: Page, x: number, y: number) {
  await still(page)
  const box = (await surface(page).boundingBox())!
  await page.mouse.click(box.x + x, box.y + y)
}

async function drawRectangle(page: Page, x: number, y: number) {
  await clickTool(page, 'Rectangle')
  await press(page, x, y)
  await press(page, x + 140, y + 90)
}

test('what is drawn is saved and is there when the drawing is opened again', async ({ page }) => {
  const server = await serve(page)
  await drawRectangle(page, 200, 100)
  await expect(shapes(page)).toHaveCount(1)
  await expect(saveState(page)).toHaveText('Saved')
  await expect.poll(() => server.drawing.elements.length).toBe(1)
  // A new drawing is in millimetres, stored with the first shape.
  expect(server.drawing.units).toBe('mm')

  await drawRectangle(page, 420, 100)
  await expect.poll(() => server.drawing.elements.length).toBe(2)
  expect(server.writes).toEqual(['PUT', 'PATCH'])

  await page.reload()
  await expect(shapes(page)).toHaveCount(2)
  await expect(saveState(page)).toHaveText('Saved')
})

test('a hidden layer is not drawn, and stays hidden', async ({ page }) => {
  const server = await serve(page)
  await clickTool(page, 'Layers')
  await page.getByRole('button', { name: 'Add layer' }).click()
  await drawRectangle(page, 200, 140)
  await expect(shapes(page)).toHaveCount(1)
  await page.getByRole('checkbox', { name: 'Visible: Layer 1' }).uncheck()
  await expect(shapes(page)).toHaveCount(0)
  await expect.poll(() => server.drawing.layers?.[0]?.visible).toBe(false)
  await expect(saveState(page)).toHaveText('Saved')
  await page.reload()
  await expect(surface(page)).toBeVisible()
  await expect(shapes(page)).toHaveCount(0)
})

test('a built-in symbol is placed as a block', async ({ page }) => {
  const server = await serve(page)
  await clickTool(page, 'Insert block')
  await press(page, 300, 200)
  await expect.poll(() => server.drawing.blocks?.map((block) => block.name)).toEqual(['tank'])
  expect(server.drawing.elements[0]).toMatchObject({ type: 'insert' })
  await expect(shapes(page).first()).toBeVisible()
})

test('someone else\'s change to the same shape stops saving until the person chooses', async ({ page }) => {
  const server = await serve(page, { elements: [rectangle] })
  server.drawing.elements[0] = { ...server.drawing.elements[0], width: 200, version: 2 }
  server.drawing.version = 2

  // The fitted view centres the one shape: press its outline, on the left.
  const box = (await shapes(page).first().boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 2)
  await clickTool(page, 'Erase')
  await expect(page.getByRole('alert')).toContainText('Someone else changed the same part of this drawing.')
  await expect(page.getByRole('alert')).toContainText('(shapes: 1)')
  await expect(saveState(page)).toHaveText('Conflict')
  await expect(shapes(page)).toHaveCount(0)

  const discarding = await answerNext(page, 'accept')
  await page.getByRole('button', { name: 'Discard mine and show theirs' }).click()
  expect(await discarding.answered).toContain('Your unsaved changes are lost.')
  await expect(shapes(page)).toHaveCount(1)
  await expect(saveState(page)).toHaveText('Saved')
  expect(server.drawing.elements[0]).toMatchObject({ width: 200 })
})

test('a failed save keeps the drawing and asks before leaving', async ({ page }) => {
  const server = await serve(page)
  // By way of the canvas, so the browser's Back has a screen of the app to go to.
  await page.getByRole('link', { name: 'Workflow' }).click()
  await page.getByRole('link', { name: 'Drawing' }).click()
  await expect(surface(page)).toBeVisible()
  await page.route('**/editor-document', (route) => route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null, message: 'Server error' }) })
    : route.fallback())
  await drawRectangle(page, 200, 100)
  await expect(saveState(page)).toHaveText('Not saved')
  await expect(shapes(page)).toHaveCount(1)

  const staying = await answerNext(page, 'dismiss')
  await page.getByRole('link', { name: 'Workflow' }).click()
  await staying.answered
  await expect(page).toHaveURL(new RegExp(`${ADDRESS}$`))

  // Until the question just answered is gone from the page, a Back is taken as part of it and not asked about.
  await expect(page.locator('dialog[data-ask]')).toHaveCount(0)

  // The browser's Back asks too, and the question is still there to be answered once the address is put back.
  const stayingAgain = await answerNext(page, 'dismiss')
  await page.evaluate(() => window.history.back())
  await stayingAgain.answered
  await expect(page).toHaveURL(new RegExp(`${ADDRESS}$`))
  await expect(shapes(page)).toHaveCount(1)
  await expect(page.locator('dialog[data-ask]')).toHaveCount(0)

  await page.unroute('**/editor-document')
  await page.getByRole('button', { name: 'Save again' }).click()
  await expect(saveState(page)).toHaveText('Saved')
  expect(server.drawing.elements).toHaveLength(1)
})

test('someone who may only read can look, zoom, print and export, and changes nothing', async ({ page }) => {
  const server = await serve(page, { elements: [rectangle], role: 'viewer' })
  await expect(page.getByText('You can view, print and export this drawing.')).toBeVisible()
  for (const name of ['Rectangle', 'Erase', 'Undo']) await expect(tool(page, name)).toHaveCount(0)
  await expect(page.locator('input[type="file"]')).toHaveCount(0)
  await clickTool(page, 'Print')
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible()
  const width = async () => (await shapes(page).first().boundingBox())!.width
  const before = await width()
  await clickTool(page, 'Zoom out')
  await expect.poll(width).toBeLessThan(before)

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export DXF' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('Press line.dxf')
  expect(await readFile(await file.path(), 'utf8')).toContain('ENTITIES')
  await page.keyboard.press('Delete')
  expect(server.writes).toEqual([])
})

const openDxf = (page: Page, lines: string[]) => page.locator('.flowmat-drafting input[type="file"]')
  .setInputFiles({ name: 'plan.dxf', mimeType: 'application/dxf', buffer: Buffer.from(lines.join('\n')) })

test('opening a DXF file asks before it replaces a drawing, and can be undone', async ({ page }) => {
  const server = await serve(page, { elements: [rectangle] })
  const dxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '500', '21', '0',
    '0', '3DFACE', '8', '0', '0', 'ENDSEC', '0', 'EOF', '']

  const refusing = await answerNext(page, 'dismiss')
  await openDxf(page, dxf)
  await refusing.answered
  await expect(shapes(page)).toHaveCount(1)
  expect(server.writes).toEqual([])

  const accepting = await answerNext(page, 'accept')
  await openDxf(page, dxf)
  await expect(page.locator('.flowmat-drafting output')).toContainText('3DFACE × 1')
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['line'])
  expect(await accepting.answered).toContain('Not read: 3DFACE × 1')
  await clickTool(page, 'Undo')
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['rectangle'])
})

test('a DXF file that cannot be read says why', async ({ page }) => {
  await serve(page)
  await openDxf(page, ['not a drawing'])
  await expect(page.locator('.flowmat-drafting output')).toContainText('Could not open the file')
})

test('a DXF file whose blocks are over the limit is not opened', async ({ page }) => {
  const server = await serve(page, { elements: [rectangle] })
  const lines = Array.from({ length: 12_000 }, (_, index) =>
    ['0', 'LINE', '8', '0', '10', String(index), '20', '0', '11', String(index), '21', '100'])
  await openDxf(page, ['0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '2', 'BIG', '10', '0', '20', '0', ...lines.flat(),
    '0', 'ENDBLK', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', '0', 'INSERT', '2', 'BIG', '8', '0', '10', '0', '20',
    '0', '0', 'ENDSEC', '0', 'EOF', ''])
  await expect(page.locator('.drawing-notice')).toContainText('larger than the 2 MiB')
  await expect(shapes(page)).toHaveCount(1)
  expect(server.writes).toEqual([])
})

test('exporting keeps blocks and Korean text, and says what the file does not hold', async ({ page }) => {
  await serve(page, { elements: [{ ...rectangle, id: 'shape-2', type: 'text', geometry: { text: '원료 구역' },
    style: { color: '#111827', fontFamily: 'sans-serif', fontSize: 20, fontWeight: 400, opacity: 1 } }] })
  await clickTool(page, 'Insert block')
  await press(page, 300, 200)
  await expect(saveState(page)).toHaveText('Saved')
  await page.locator('.drawing-head').getByLabel('Scale 1:').fill('100')
  await page.locator('.drawing-head').getByLabel('Scale 1:').press('Enter')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export DXF' }).click()
  const written = await readFile(await (await download).path(), 'utf8')
  expect(written).toContain('원료 구역')
  expect(written).toContain('INSERT')
  await expect(page.getByText('Changes someone else saved were added to your drawing.')).toHaveCount(0)
  await expect(page.locator('p.drawing-notice')).toContainText('Not in the DXF file as it was: the drawing scale')
})

test('a DXF file nothing can be read from leaves the drawing as it was', async ({ page }) => {
  const server = await serve(page, { elements: [rectangle] })
  await openDxf(page, ['0', 'SECTION', '2', 'ENTITIES', '0', '3DFACE', '8', '0', '0', 'ENDSEC', '0', 'EOF', ''])
  await expect(page.locator('.drawing-notice')).toContainText('Nothing in this file could be read')
  await expect(page.locator('.drawing-notice')).toContainText('3DFACE × 1')
  await expect(shapes(page)).toHaveCount(1)
  expect(server.writes).toEqual([])
})

test('someone else\'s shape arrives with my save, and undo still takes back only mine', async ({ page }) => {
  const server = await serve(page, { elements: [rectangle] })
  // Someone else adds a shape with the number the next of mine will get.
  server.drawing.elements.push({ ...rectangle, id: 'shape-2', x: 600, order: 2 })
  server.drawing.version = 2

  await drawRectangle(page, 200, 300)
  await expect(page.getByText('Changes someone else saved were added to your drawing.')).toBeVisible()
  // Their shape lies outside the view, and the editor draws what is in view.
  await clickTool(page, 'Zoom extents')
  await expect(shapes(page)).toHaveCount(3)
  await expect.poll(() => server.drawing.elements.length).toBe(3)

  await clickTool(page, 'Undo')
  await expect(shapes(page)).toHaveCount(2)
  await expect.poll(() => server.drawing.elements.map((element) => element.id).sort()).toEqual(['shape-1', 'shape-2'])
  expect(server.drawing.elements.find((element) => element.id === 'shape-2')).toMatchObject({ x: 600 })
})

test('a change of units or scale is one step of undo, and keeps the steps before it', async ({ page }) => {
  const server = await serve(page)
  await drawRectangle(page, 200, 100)
  await page.locator('.drawing-head').getByLabel('Scale 1:').fill('50')
  await page.locator('.drawing-head').getByLabel('Scale 1:').press('Enter')
  await expect.poll(() => server.drawing.drawingScale).toBe(50)
  await clickTool(page, 'Undo')
  await expect.poll(() => server.drawing.drawingScale).toBeUndefined()
  await clickTool(page, 'Undo')
  await expect(shapes(page)).toHaveCount(0)
})

test('leaving while a save is on its way waits for it instead of asking', async ({ page }) => {
  const server = await serve(page)
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/editor-document', async (route) => {
    if (route.request().method() === 'PUT') await held
    await route.fallback()
  })
  const asked: string[] = []
  await onAsk(page, async (dialog) => { asked.push(dialog.message()); await dialog.dismiss() })
  await drawRectangle(page, 200, 100)
  await expect(saveState(page)).toHaveText('Saving…')
  await page.getByRole('link', { name: 'Workflow' }).click()
  await expect(page).toHaveURL(new RegExp(`${ADDRESS}$`))
  release()
  await expect(page).toHaveURL(/\/workflows\/wf-draw$/)
  expect(asked).toEqual([])
  expect(server.drawing.elements).toHaveLength(1)
})

test('one drag of a grip saves once', async ({ page }) => {
  const server = await serve(page, { elements: [rectangle] })
  const box = (await shapes(page).first().boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 2)
  // The corner's grip is on the corner of the outline.
  const corner = { x: box.x + box.width, y: box.y + box.height }
  await page.mouse.move(corner.x, corner.y)
  await page.mouse.down()
  await page.mouse.move(corner.x - 60, corner.y - 50, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => server.writes).toEqual(['PATCH'])
  await expect(saveState(page)).toHaveText('Saved')
  expect(server.writes).toEqual(['PATCH'])
  expect(server.drawing.elements[0].width).toBeLessThan(160)
})

test('typing in the drawing runs a command, typing in the fields beside it does not', async ({ page }) => {
  await serve(page)
  const scale = page.locator('.drawing-head').getByLabel('Scale 1:')
  await scale.pressSequentially('L ')
  await expect(tool(page, 'Line')).toHaveAttribute('aria-pressed', 'false')
  await press(page, 100, 100)
  await page.keyboard.type('L ')
  await expect(tool(page, 'Line')).toHaveAttribute('aria-pressed', 'true')
})

test('the screen opens with the menu closed, leaving the drawing its width', async ({ page }) => {
  await serve(page)
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible()
  await expect(page.locator('.shell-side')).toHaveCount(0)
})

test('the workflow\'s process boxes are outlined to draw to, and are not part of the drawing', async ({ page }) => {
  const server = await serve(page, { processes: [{ processId: 'proc-1', projectId: 'prj-e2e', workflowId: 'wf-draw',
    processName: 'Press', processType: 'process', nodeType: 'process', processStatus: 'ready', colorScheme: 'slate',
    posX: 100, posY: 100, width: 150, height: 72, processDesc: null, version: 1, versionNonce: 1 }] })
  await expect(surface(page).locator('.flowmat-drafting-reference')).toHaveCount(1)
  await expect(shapes(page)).toHaveCount(0)
  await drawRectangle(page, 80, 40)
  await expect.poll(() => server.drawing.elements.length).toBe(1)
})

test('the workflow canvas has a Drawing link, and the drawing has a way back', async ({ page }) => {
  await serve(page, { elements: [rectangle] })
  await page.getByRole('link', { name: 'Workflow' }).click()
  await expect(page).toHaveURL(/\/workflows\/wf-draw$/)
  await page.getByRole('link', { name: 'Drawing' }).click()
  await expect(page).toHaveURL(new RegExp(`${ADDRESS}$`))
  await expect(shapes(page)).toHaveCount(1)
})

test('copy and paste go to the drawing, and the grid choice is remembered', async ({ page }) => {
  const server = await serve(page, { elements: [rectangle] })
  const box = (await shapes(page).first().boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 2)
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => server.drawing.elements.length).toBe(2)
  // A new id of its own, which no one else's new shape will have.
  expect(server.drawing.elements.map((element) => element.id).filter((id) => /^shape-x[0-9a-f]{8}$/.test(id))).toHaveLength(1)

  await (await toolbarField(page, 'checkbox', 'Grid snap')).check()
  await page.reload()
  await expect(await toolbarField(page, 'checkbox', 'Grid snap')).toBeChecked()
})

test('the screen is in Korean when the app is', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  await serve(page)
  await expect(tool(page, '사각형')).toBeVisible()
  await page.getByRole('tab', { name: '주석·치수' }).click()
  await expect(tool(page, '여러 줄 문자')).toBeVisible()
})

test('leaving by the Back button with something unsaved is possible after saying so', async ({ page }) => {
  await serve(page)
  await page.getByRole('link', { name: 'Workflow' }).click()
  await page.getByRole('link', { name: 'Drawing' }).click()
  await expect(surface(page)).toBeVisible()
  await page.route('**/editor-document', (route) => route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null, message: 'Server error' }) })
    : route.fallback())
  await drawRectangle(page, 200, 100)
  await expect(saveState(page)).toHaveText('Not saved')

  const leaving = await answerNext(page, 'accept')
  await page.evaluate(() => window.history.back())
  await leaving.answered
  await expect(page).toHaveURL(/\/workflows\/wf-draw$/)
})

test('a leader is drawn with its note, saved, and there when the drawing is opened again', async ({ page }) => {
  const server = await serve(page)
  await clickTool(page, 'Leader')
  await press(page, 300, 300)
  await press(page, 420, 200)
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: 'Note' }).fill('M8\n4 holes')
  await page.keyboard.press('Control+Enter')
  await expect(saveState(page)).toHaveText('Saved')
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['leader'])
  expect(server.drawing.elements[0]).toMatchObject({ geometry: { text: 'M8\n4 holes' } })
  expect(server.drawing.schemaVersion).toBe(3)

  await page.reload()
  await expect(shapes(page)).toHaveCount(1)
  await expect(shapes(page).first()).toContainText('4 holes')
  await expect(saveState(page)).toHaveText('Saved')
})

test('a LEADER of a DXF file comes in as a leader', async ({ page }) => {
  const server = await serve(page)
  await openDxf(page, ['0', 'SECTION', '2', 'ENTITIES', '0', 'LEADER', '8', '0', '71', '1', '76', '2', '10', '0', '20', '0',
    '10', '600', '20', '400', '0', 'ENDSEC', '0', 'EOF', ''])
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['leader'])
  expect((server.drawing.elements[0] as unknown as { geometry: { points: unknown[] } }).geometry.points).toHaveLength(2)
  await expect(shapes(page)).toHaveCount(1)
})

/** A dimension's two points on the canvas, as the server holds them. */
function measuredAt(server: { drawing: Drawing }) {
  const dimension = server.drawing.elements.find((element) => element.type === 'dimension') as unknown as
    { x: number; geometry: { from: { x: number }; to: { x: number }; anchors?: object } } | undefined
  if (!dimension) return null
  return { length: Math.round(dimension.geometry.to.x - dimension.geometry.from.x),
    anchored: Object.keys(dimension.geometry.anchors ?? {}).sort() }
}

test('a dimension snapped to a rectangle follows it, goes back in one undo, and follows after reopening', async ({ page }) => {
  const server = await serve(page)
  await drawRectangle(page, 200, 200)
  await clickTool(page, 'Linear dimension')
  await press(page, 200, 200)
  await press(page, 340, 200)
  await press(page, 270, 140)
  await expect.poll(() => measuredAt(server)?.anchored).toEqual(['from', 'to'])
  const before = measuredAt(server)!.length
  const words = shapes(page).filter({ hasText: /\d/ })
  const written = await words.textContent()

  // Widens the rectangle by its bottom right corner, wherever the view has it.
  const widen = async () => {
    const id = server.drawing.elements.find((element) => element.type === 'rectangle')!.id
    const box = (await surface(page).locator(`[data-element-id="${id}"]`).boundingBox())!
    await clickTool(page, 'Select')
    await page.mouse.click(box.x + 1, box.y + box.height / 2)
    // The grips are there once the rectangle is selected; a drag begun before that moves nothing.
    await expect(tool(page, 'Erase')).toBeEnabled()
    await still(page)
    await page.mouse.move(box.x + box.width, box.y + box.height)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 1.5, box.y + box.height, { steps: 5 })
    await page.mouse.up()
  }
  await widen()
  await expect.poll(() => measuredAt(server)!.length).toBeGreaterThan(before)
  await expect(words).not.toHaveText(written!)

  const rectangleWidth = () => Math.round((server.drawing.elements.find((element) => element.type === 'rectangle') as
    unknown as { width: number }).width)
  await clickTool(page, 'Undo')
  await expect.poll(() => [measuredAt(server)!.length, rectangleWidth()]).toEqual([before, before])
  await expect(words).toHaveText(written!)

  await page.reload()
  await expect(shapes(page)).toHaveCount(2)
  await widen()
  await expect.poll(() => measuredAt(server)!.length).toBeGreaterThan(before)
  expect(measuredAt(server)!.length).toBe(rectangleWidth())
})

test('a point, a construction line and a spline are drawn, saved and there when opened again', async ({ page }) => {
  const server = await serve(page)
  await clickTool(page, 'Point')
  await press(page, 200, 120)
  await clickTool(page, 'Construction line')
  await press(page, 300, 300)
  await press(page, 420, 340)
  await page.keyboard.press('Escape')
  await clickTool(page, 'Spline')
  await press(page, 500, 300)
  await press(page, 560, 200)
  await press(page, 620, 300)
  await page.keyboard.press('Enter')
  await expect.poll(() => server.drawing.elements.map((element) => element.type).sort()).toEqual(['point', 'polyline', 'xline'])
  await expect(saveState(page)).toHaveText('Saved')
  const spline = () => server.drawing.elements.find((element) => element.type === 'polyline') as unknown as
    { geometry: { spline?: object } }
  expect(spline().geometry.spline).toBeTruthy()
  expect(server.drawing.schemaVersion).toBe(4)

  await page.reload()
  await expect(shapes(page)).toHaveCount(3)
  await expect(saveState(page)).toHaveText('Saved')
  expect(spline().geometry.spline).toBeTruthy()
})

test('a drawing saved by a newer screen says to load the page again', async ({ page }) => {
  const server = await serve(page)
  server.drawing.schemaVersion = 8
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('This drawing was saved by a newer screen. Reload the page.')
  await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible()
  await expect(surface(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Workflow' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'newer screen' })).toBeVisible()
  await page.getByRole('tab', { name: 'Annotate' }).click()
  await expect(page.getByRole('button', { name: 'Rectangle', exact: true }).first()).toBeDisabled()
  expect(server.writes).toEqual([])
})

test('a table is made, its cells are written, saved, there when opened again and in the DXF and SVG files', async ({ page }) => {
  const server = await serve(page)
  await clickTool(page, 'Table')
  await page.getByLabel('Rows').fill('2')
  await page.getByLabel('Columns').fill('2')
  await press(page, 300, 250)
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['table'])
  await expect(saveState(page)).toHaveText('Saved')
  expect(server.drawing.schemaVersion).toBe(5)

  await clickTool(page, 'Select')
  const box = (await shapes(page).first().boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 4)
  await page.getByLabel('Cell text').fill('부품 A')
  await page.getByRole('button', { name: 'Apply' }).click()
  const cells = () => (server.drawing.elements[0] as unknown as { geometry: { cells: { text: string }[] } }).geometry.cells
  await expect.poll(() => cells().map((cell) => cell.text)).toEqual(['부품 A'])
  await expect(saveState(page)).toHaveText('Saved')

  await page.reload()
  await expect(shapes(page)).toHaveCount(1)
  await expect(shapes(page).first()).toContainText('부품 A')
  await expect(saveState(page)).toHaveText('Saved')

  const dxf = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export DXF' }).click()
  const written = await readFile(await (await dxf).path(), 'utf8')
  expect(written).toContain('INSERT')
  expect(written).toContain('부품 A')

  await clickTool(page, 'Print')
  const svg = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save SVG' }).click()
  expect(await readFile(await (await svg).path(), 'utf8')).toContain('부품 A')
})

test('a table is made on the Korean screen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  const server = await serve(page)
  await clickTool(page, '표')
  await press(page, 300, 250)
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['table'])
  await clickTool(page, '선택')
  const box = (await shapes(page).first().boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 6)
  await page.getByLabel('칸 글').fill('품명')
  await page.getByRole('button', { name: '적용' }).click()
  await expect(shapes(page).first()).toContainText('품명')
  await page.screenshot({ path: 'test-results/table-korean.png' })
})

/** The workflow's channel, as far as this screen speaks it (STOMP frames end with a NUL); `tell` says it was saved. */
async function channel(page: Page) {
  const said = { tell: () => {} }
  await page.routeWebSocket(/\/api\/ws\//, (socket) => {
    socket.onMessage((data) => {
      const [command, ...lines] = String(data).split('\n')
      const header = (name: string) => lines.find((line) => line.startsWith(`${name}:`))?.slice(name.length + 1)
      if (command === 'CONNECT') socket.send('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0')
      const destination = header('destination')
      if (command === 'SUBSCRIBE' && destination?.endsWith('/graph')) {
        const subscription = header('id')
        said.tell = () => socket.send(`MESSAGE\ndestination:${destination}\nsubscription:${subscription}\nmessage-id:1\n\n${
          JSON.stringify({ changeType: 'EDITOR_DOCUMENT_UPDATED', workflowId: 'wf-draw', entityId: 'wf-draw', seq: 1 })}\0`)
      }
    })
  })
  return said
}

/** An empty drawing open with its channel listening, and the read that follows connecting over. */
async function openListening(page: Page, role: 'owner' | 'viewer') {
  const said = await channel(page)
  const server = await serve(page, { role })
  await expect(shapes(page)).toHaveCount(0)
  await page.waitForTimeout(500)
  return { server, tell: () => said.tell() }
}

function savedElsewhere(drawing: Drawing, change: Partial<Drawing>) {
  Object.assign(drawing, change, { version: drawing.version + 1 })
}

test('someone who may only read sees what others save while the drawing is open', async ({ page }) => {
  const { server, tell } = await openListening(page, 'viewer')

  savedElsewhere(server.drawing, { elements: [{ ...rectangle }] })
  tell()

  await expect(shapes(page)).toHaveCount(1)
  expect(server.writes).toEqual([])
})

for (const role of ['owner', 'viewer'] as const) {
  // A new drawing is shown in millimetres that nobody chose: another unit saved elsewhere is no change of the same thing.
  test(`another unit saved first is taken without a question (${role})`, async ({ page }) => {
    const { server, tell } = await openListening(page, role)

    savedElsewhere(server.drawing, { units: 'cm', elements: [{ ...rectangle }] })
    tell()

    await expect(shapes(page)).toHaveCount(1)
    await expect(page.getByRole('alert')).toHaveCount(0)
    if (role === 'owner') {
      await expect(page.getByRole('combobox', { name: 'Units' })).toHaveValue('cm')
      await expect(page.getByText('The drawing is now in cm.')).toBeVisible()
    }
    expect(server.writes).toEqual([])
  })

  test(`being shut out of the drawing is said (${role})`, async ({ page }) => {
    const { server, tell } = await openListening(page, role)

    server.refusing = 403
    tell()

    await expect(page.getByRole('alert')).toContainText('You can no longer see this drawing.')
    await expect(page.getByRole('button', { name: 'Save again' })).toHaveCount(role === 'owner' ? 1 : 0)
  })

  test(`a drawing saved by a newer screen while open asks to load the page again (${role})`, async ({ page }) => {
    const { server, tell } = await openListening(page, role)

    savedElsewhere(server.drawing, { schemaVersion: 99 })
    tell()

    await expect(page.getByRole('alert')).toContainText('newer screen')
    await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible()
  })
}

test('a first shape drawn while another unit was saved keeps both, in the saved unit', async ({ page }) => {
  const server = await serve(page)
  savedElsewhere(server.drawing, { units: 'cm', elements: [{ ...rectangle }] })

  await drawRectangle(page, 500, 400)

  await expect(saveState(page)).toHaveText('Saved')
  await expect(shapes(page)).toHaveCount(2)
  await expect(page.getByText('The drawing is now in cm.')).toBeVisible()
  expect(server.drawing.units).toBe('cm')
})

/** Every control in the head and the toolbar, and the pairs of them that lie over each other. */
function layout(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.flowmat-drafting [role="toolbar"]')!
    const controls = [...document.querySelectorAll<HTMLElement>(
      '.drawing-head button, .drawing-head select, .drawing-head input, .flowmat-drafting [role="toolbar"] :is(button, label)')]
      // The other tabs' tools lie unseen behind the open one's, which keeps the toolbar one height.
      .filter((element) => element.checkVisibility({ visibilityProperty: true }))
      .map((element) => ({ name: (element.textContent || element.tagName).trim(), box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0)
    const over: string[] = []
    controls.forEach((one, index) => controls.slice(index + 1).forEach((other) => {
      const across = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left)
      const down = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top)
      if (across > 0.5 && down > 0.5) over.push(`${one.name} / ${other.name}`)
    }))
    // The panels that float over the drawing leave the head and the toolbar free.
    for (const panel of document.querySelectorAll('.flowmat-drafting-panels > *')) {
      const box = panel.getBoundingClientRect()
      for (const one of controls) {
        const across = Math.min(one.box.right, box.right) - Math.max(one.box.left, box.left)
        const down = Math.min(one.box.bottom, box.bottom) - Math.max(one.box.top, box.top)
        if (box.width > 0 && across > 0.5 && down > 0.5) over.push(`panel / ${one.name}`)
      }
    }
    const outside = controls.filter(({ box }) => box.left < 0 || box.right > window.innerWidth + 0.5).map(({ name }) => name)
    return { over, outside, sideways: bar.scrollWidth - bar.clientWidth }
  })
}

for (const language of ['en', 'ko']) {
  test(`on every tab all tools are in sight and none lies over another, 1920 to 1024 wide (${language})`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.addInitScript((value) => localStorage.setItem('flowmat.language', value), language)
    await serve(page)
    const tabs = page.locator('.flowmat-drafting [role="tab"][data-group]')
    await expect(tabs).toHaveCount(8)
    for (const [width, height] of [[1920, 1080], [1440, 900], [1280, 720], [1024, 768]]) {
      await page.setViewportSize({ width, height })
      for (let index = 0; index < 8; index++) {
        await tabs.nth(index).click()
        const where = `${width}, tab ${index}`
        await expect.poll(async () => (await layout(page)).sideways, where).toBeLessThanOrEqual(0)
        const found = await layout(page)
        expect(found.over, where).toEqual([])
        expect(found.outside, where).toEqual([])
      }
      expect((await surface(page).boundingBox())!.height, `${width}`).toBeGreaterThanOrEqual(300)
      // With the print and find panels open too.
      const korean = language === 'ko'
      for (const name of [korean ? '인쇄' : 'Print', korean ? '찾아 바꾸기' : 'Find and replace']) {
        await clickTool(page, name)
        expect((await layout(page)).over, `${width}, ${name} open`).toEqual([])
        await clickTool(page, name)
      }
    }
  })
}

test('the new commands are named in Korean, undone in one step and there when opened again', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  const server = await serve(page)
  await clickTool(page, '선')
  await press(page, 300, 300)
  await press(page, 540, 300)
  await page.keyboard.press('Escape')
  await expect.poll(() => server.drawing.elements.length).toBe(1)

  // DIVIDE into four places three points; one undo takes all three back.
  await clickTool(page, '등분')
  await page.getByRole('textbox', { name: '등분 수' }).fill('4')
  await press(page, 420, 300)
  await expect.poll(() => server.drawing.elements.map((element) => element.type).sort())
    .toEqual(['line', 'point', 'point', 'point'])
  await tool(page, '실행 취소').click()
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['line'])
  await tool(page, '다시 실행').click()
  await expect.poll(() => server.drawing.elements.length).toBe(4)

  for (const [tab, names] of [['고치기', ['경로 배열', '길이 분할', '길이 조정']], ['검사·정리', ['찾아 바꾸기', '빠른 선택', '겹침 정리']]] as const) {
    await page.getByRole('tab', { name: tab }).click()
    for (const name of names) await expect(tool(page, name)).toBeVisible()
  }
  await expect(page.getByRole('status', { name: '저장 상태' })).toHaveText('저장됨')
  await page.reload()
  await expect(shapes(page)).toHaveCount(4)
})

// What shows others' saves waits while a tool other than Select is in hand, which it reads from the toolbar.
test('Select is the first toggle of the toolbar, on every tab', async ({ page }) => {
  await serve(page)
  const first = page.locator('.flowmat-drafting [role="toolbar"] button[aria-pressed]').first()
  await expect(first).toHaveAccessibleName('Select')
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await clickTool(page, 'Line')
  await expect(first).toHaveAttribute('aria-pressed', 'false')
})

test('a dimension style is saved, put on a dimension and there when the drawing is opened again (Korean)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  const server = await serve(page)
  await clickTool(page, '정렬 치수')
  await press(page, 200, 300)
  await press(page, 400, 300)
  await press(page, 300, 240)
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['dimension'])
  await clickTool(page, '선택')

  await clickTool(page, '치수 스타일')
  const panel = page.getByRole('group', { name: '치수 스타일' })
  await panel.getByLabel('이름').fill('평면도')
  await panel.getByLabel('종이 위 글자 높이 (mm)').fill('5')
  await panel.getByRole('button', { name: '스타일 저장' }).click()
  const styles = () => (server.drawing.dimensionStyles ?? []) as { id: string; name: string }[]
  await expect.poll(() => styles().map((style) => style.name)).toEqual(['평면도'])

  await still(page)
  await shapes(page).first().locator('text').click()
  await panel.getByRole('button', { name: '선택에 적용' }).click()
  const styleId = () => (server.drawing.elements[0] as unknown as { geometry: { styleId?: string } }).geometry.styleId
  await expect.poll(styleId).toBe(styles()[0].id)
  await expect(page.getByRole('status', { name: '저장 상태' })).toHaveText('저장됨')

  await page.reload()
  await expect(shapes(page)).toHaveCount(1)
  await clickTool(page, '치수 스타일')
  await expect(panel.getByRole('combobox', { name: '스타일' }).locator('option')).toContainText(['(새 스타일)', '평면도'])
  expect(styleId()).toBe(styles()[0].id)
})

test('choosing a shape neither moves the drawing nor lays its fields over the shape, and the style panel fits', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  // One shape high in the drawing, where the fields of a selection would otherwise lie.
  const server = await serve(page, { elements: [{ ...rectangle, x: 20, y: 10, width: 120, height: 40 }] })
  expect(server.drawing.elements).toHaveLength(1)
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    await page.setViewportSize({ width, height })
    await clickTool(page, '선택')
    await page.keyboard.press('Escape')
    await still(page)
    const before = (await surface(page).boundingBox())!
    const shape = (await shapes(page).first().boundingBox())!
    await page.mouse.click(shape.x + 1, shape.y + shape.height / 2)
    const fields = page.locator('.flowmat-drafting-options')
    await expect(fields).toBeVisible()
    await still(page)
    expect(await surface(page).boundingBox(), `${width}`).toEqual(before)
    const chosen = (await shapes(page).first().boundingBox())!
    const laid = (await fields.boundingBox())!
    expect(laid.y >= chosen.y + chosen.height || laid.y + laid.height <= chosen.y
      || laid.x >= chosen.x + chosen.width, `${width}: the fields lie over the shape`).toBe(true)

    await clickTool(page, '치수 스타일')
    const panel = page.getByRole('group', { name: '치수 스타일' })
    await expect(panel).toBeVisible()
    const box = (await panel.boundingBox())!
    expect(box.x, `${width}`).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, `${width}`).toBeLessThanOrEqual(width + 0.5)
    await clickTool(page, '치수 스타일')
    await expect(panel).toHaveCount(0)
  }
})

// A full save must neither drop the stored layouts nor say there are none.
test('a change on the screen leaves the stored layouts as they are, and makes none', async ({ page }) => {
  const layouts = [{ id: 'layout-1', name: 'Plan', paper: 'A3', landscape: true, viewports: [],
    elements: [{ ...rectangle, id: 'shape-90' }] }]
  const server = await serve(page, { elements: [{ ...rectangle }] })
  savedElsewhere(server.drawing, { layouts, schemaVersion: 6 })
  await page.reload()
  await expect(shapes(page)).toHaveCount(1)
  await expect(page.getByRole('tab', { name: 'Model' })).toBeVisible()

  await page.getByRole('combobox', { name: 'Units' }).selectOption('cm')
  await expect.poll(() => server.writes).toEqual(['PUT'])
  await expect(saveState(page)).toHaveText('Saved')
  expect(server.drawing.layouts).toMatchObject([{ id: 'layout-1', name: 'Plan', elements: [{ id: 'shape-90' }] }])

  delete server.drawing.layouts
  await page.reload()
  await expect(shapes(page)).toHaveCount(1)
  await page.getByRole('combobox', { name: 'Units' }).selectOption('m')
  await expect.poll(() => server.writes).toEqual(['PUT', 'PUT'])
  expect(server.drawing).not.toHaveProperty('layouts')
})

const sheet = (id: string, name: string) => ({ id, name, paper: 'A3', landscape: true, viewports: [], elements: [] })

/** My line on the paper of the first layout, after `theirs` was saved by someone else. */
async function drawOnSheetWhile(page: Page, theirs: (drawing: Drawing) => Partial<Drawing>) {
  const server = await serve(page)
  savedElsewhere(server.drawing, { layouts: [sheet('layout-1', 'Plan'), sheet('layout-2', 'Detail')], schemaVersion: 6 })
  await page.reload()
  await page.getByRole('tab', { name: 'Plan' }).click()
  await page.getByRole('button', { name: 'Draw on the paper' }).click()
  savedElsewhere(server.drawing, theirs(server.drawing))
  await clickTool(page, 'Line')
  await press(page, 300, 300)
  await press(page, 500, 300)
  await page.keyboard.press('Escape')
  return server
}

type Sheet = { id: string; name: string; elements: { type: string }[] }
const sheets = (drawing: Drawing) => drawing.layouts as unknown as Sheet[]
const renamed = (drawing: Drawing, id: string) =>
  ({ layouts: sheets(drawing).map((one) => (one.id === id ? { ...one, name: `${one.name} B` } : one)) })

test('two people changing different layouts keep both changes', async ({ page }) => {
  const server = await drawOnSheetWhile(page, (drawing) => renamed(drawing, 'layout-2'))

  await expect(saveState(page)).toHaveText('Saved')
  expect(sheets(server.drawing).map((one) => [one.name, one.elements.map((element) => element.type)]))
    .toEqual([['Plan', ['line']], ['Detail B', []]])
})

// On one sheet, only the same thing changed by both is a question.
test('a line drawn on a layout someone else renamed keeps both', async ({ page }) => {
  const server = await drawOnSheetWhile(page, (drawing) => renamed(drawing, 'layout-1'))

  await expect(saveState(page)).toHaveText('Saved')
  expect(sheets(server.drawing)[0]).toMatchObject({ name: 'Plan B', elements: [{ type: 'line' }] })
})

test('two people renaming the same layout are asked which to keep', async ({ page }) => {
  const server = await serve(page)
  savedElsewhere(server.drawing, { layouts: [sheet('layout-1', 'Plan')], schemaVersion: 6 })
  await page.reload()
  await page.getByRole('tab', { name: 'Plan' }).click()
  savedElsewhere(server.drawing, renamed(server.drawing, 'layout-1'))
  const name = page.getByLabel('Layout name')
  await name.fill('Mine')
  await name.press('Enter')

  await expect(page.getByRole('alert')).toContainText('Someone else changed the same part of this drawing')
  await expect(page.getByRole('alert')).toContainText('layouts')
  expect(sheets(server.drawing)[0].name).toBe('Plan B')

  const accepting = await answerNext(page, 'accept')
  await page.getByRole('button', { name: 'Save mine over theirs' }).click()
  await accepting.answered
  await expect(saveState(page)).toHaveText('Saved')
  expect(sheets(server.drawing).map((one) => one.name)).toEqual(['Mine'])
})

// Someone deletes the layout being looked at while the other types in a field of the screen: the typing stays put.
test('a layout deleted by someone else takes no focus from a field outside the editor', async ({ page }) => {
  const said = await channel(page)
  const server = await serve(page)
  savedElsewhere(server.drawing, { layouts: [sheet('layout-1', 'Plan')], schemaVersion: 6 })
  await page.reload()
  await page.getByRole('tab', { name: 'Plan' }).click()
  await page.waitForTimeout(500)
  const scale = page.getByRole('textbox', { name: 'Scale 1:' })
  await scale.click()
  await scale.pressSequentially('5')

  savedElsewhere(server.drawing, { layouts: [] })
  said.tell()

  await expect(page.getByRole('tab', { name: 'Plan' })).toHaveCount(0)
  await expect(scale).toBeFocused()
  await scale.pressSequentially('0')
  await expect(scale).toHaveValue('50')
})

test('the sheets fit and stay apart from the tools, in Korean, 1440 to 390 wide', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  const server = await serve(page, { elements: [{ ...rectangle }] })
  await page.getByRole('button', { name: '새 배치' }).click()
  await expect.poll(() => (server.drawing.layouts as unknown[] | undefined)?.length).toBe(1)
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    await page.setViewportSize({ width, height })
    for (const name of ['새 배치', '배치 삭제']) {
      const control = page.getByRole('button', { name, exact: true })
      if (await control.count() === 0) continue
      const box = (await control.boundingBox())!
      expect(box.x, `${width} ${name}`).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, `${width} ${name}`).toBeLessThanOrEqual(width + 0.5)
    }
    await page.screenshot({ path: `test-results/sheet-${width}.png` })
    await page.getByRole('button', { name: '종이에 그리기' }).click()
    await page.screenshot({ path: `test-results/paper-${width}.png` })
    await page.getByRole('button', { name: '용지로 돌아가기' }).or(page.getByRole('button', { name: '그리기 마침' })).click()
  }
})

// While a sheet is drawn on, the model's editor stays in the page out of sight with Select still chosen: it is the sheet's
// tool that says whether others' changes have to wait.
test('others\' changes wait while a tool is in hand on the paper, and come in on Select', async ({ page }) => {
  const said = await channel(page)
  const server = await serve(page)
  savedElsewhere(server.drawing, { layouts: [sheet('layout-1', 'Plan')], schemaVersion: 6 })
  await page.reload()
  await page.getByRole('tab', { name: 'Plan' }).click()
  await page.getByRole('button', { name: 'Draw on the paper' }).click()
  await clickTool(page, 'Line')
  await page.waitForTimeout(500)

  savedElsewhere(server.drawing, { elements: [{ ...rectangle }] })
  said.tell()
  const words = page.getByText('Changes someone else saved were added to your drawing.')
  await page.waitForTimeout(1500)
  await expect(words).toHaveCount(0)

  await clickTool(page, 'Select')
  await expect(words).toBeVisible()
  expect(server.writes).toEqual([])
})

test('others\' changes wait while the view inside a viewport is dragged, and both are kept', async ({ page }) => {
  const said = await channel(page)
  const server = await serve(page)
  const viewport = { id: 'viewport-1', x: 40, y: 40, width: 300, height: 200, center: { x: 100, y: 100 }, scale: 1 }
  savedElsewhere(server.drawing, { layouts: [{ ...sheet('layout-1', 'Plan'), viewports: [viewport] }], schemaVersion: 6 })
  await page.reload()
  await page.getByRole('tab', { name: 'Plan' }).click()
  const window = page.locator('.flowmat-drafting-window').first()
  await window.click()
  await page.getByRole('button', { name: 'Move the view' }).click()
  await page.waitForTimeout(500)
  const box = (await window.boundingBox())!

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30, { steps: 5 })
  savedElsewhere(server.drawing, { elements: [{ ...rectangle }] })
  said.tell()
  const words = page.getByText('Changes someone else saved were added to your drawing.')
  await page.waitForTimeout(1500)
  await expect(words).toHaveCount(0)
  await page.mouse.up()

  await expect(words).toBeVisible()
  await expect(saveState(page)).toHaveText('Saved')
  const stored = server.drawing.layouts as unknown as { viewports: { center: { x: number; y: number } }[] }[]
  expect(stored[0].viewports[0].center).not.toEqual(viewport.center)
  expect(server.drawing.elements).toHaveLength(1)
})

test('a dimension style\'s factor, prefix and suffix are saved and there when the drawing is opened again', async ({ page }) => {
  const server = await serve(page)
  await clickTool(page, 'Aligned dimension')
  await press(page, 200, 300)
  await press(page, 400, 300)
  await press(page, 300, 240)
  await expect.poll(() => server.drawing.elements.map((element) => element.type)).toEqual(['dimension'])
  await clickTool(page, 'Select')
  await clickTool(page, 'Dimension styles')
  const panel = page.getByRole('group', { name: 'Dimension styles' })
  await panel.getByLabel('Name').fill('Half')
  await panel.getByLabel('Text height on paper (mm)').fill('5')
  await panel.getByLabel('Measured value times').fill('0.5')
  await panel.getByLabel('Prefix').fill('R ')
  await panel.getByLabel('Suffix').fill(' mm')
  await panel.getByRole('button', { name: 'Save style' }).click()
  await still(page)
  await shapes(page).first().locator('text').click()
  await panel.getByRole('button', { name: 'Apply to selection' }).click()
  const written = () => (server.drawing.elements[0] as unknown as { style: Record<string, unknown> }).style
  await expect.poll(written).toMatchObject({ factor: 0.5, prefix: 'R ', suffix: ' mm' })
  await expect(saveState(page)).toHaveText('Saved')
  const words = shapes(page).first().locator('text')
  await expect(words).toHaveText(/^R .* mm$/)
  const said = (await words.textContent())!

  await page.reload()
  await expect(shapes(page).first().locator('text')).toHaveText(said)
  await clickTool(page, 'Dimension styles')
  await panel.getByRole('combobox', { name: 'Style' }).selectOption({ label: 'Half' })
  await expect(panel.getByLabel('Measured value times')).toHaveValue('0.5')
  await expect(panel.getByLabel('Prefix')).toHaveValue('R ')
  await expect(panel.getByLabel('Suffix')).toHaveValue(' mm')
})

// A block of one rectangle, placed once.
const part = { ...rectangle, id: 'inner-1', x: 0, y: 0, width: 80, height: 50 }
const placed = { id: 'shape-2', type: 'insert', x: 200, y: 150, width: 80, height: 50, rotation: 0, opacity: 1,
  parentId: null, locked: false, hidden: false, order: 1, geometry: { blockId: 'block-1', scale: 1 }, style: {},
  version: 1, versionNonce: 1 }

async function editingBlock(page: Page) {
  const server = await serve(page)
  savedElsewhere(server.drawing, { elements: [placed], blocks: [{ id: 'block-1', name: 'Pump',
    base: { x: 0, y: 0 }, elements: [part] }] as never })
  await page.reload()
  const box = (await shapes(page).first().boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 2)
  await page.getByRole('tab', { name: 'Blocks and tables' }).click()
  await page.getByRole('button', { name: 'Edit block' }).click()
  await expect(page.getByText('Editing block: Pump')).toBeVisible()
  return server
}

test('a block being edited is not saved until it is closed, and leaving asks first', async ({ page }) => {
  const server = await editingBlock(page)
  expect((await surface(page).boundingBox())!.height).toBeGreaterThanOrEqual(300)
  await clickTool(page, 'Line')
  await press(page, 300, 300)
  await press(page, 500, 300)
  await page.keyboard.press('Escape')
  await page.screenshot({ path: 'test-results/block-edit.png' })
  expect(server.writes).toEqual([])

  const staying = await answerNext(page, 'dismiss')
  await page.getByRole('link', { name: 'Workflow' }).click()
  expect(await staying.answered).toContain('block being edited is not saved')
  await expect(page.getByText('Editing block: Pump')).toBeVisible()

  await page.getByRole('button', { name: 'Save and close' }).click()
  await expect.poll(() => server.writes).toEqual(['PUT'])
  await expect(saveState(page)).toHaveText('Saved')
  expect((server.drawing.blocks as unknown as { elements: unknown[] }[])[0].elements).toHaveLength(2)
  await page.getByRole('link', { name: 'Workflow' }).click()
  await expect(page).not.toHaveURL(/\/drawing$/)
})

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`the properties window leaves the tools free and keeps what is typed while others save (${width})`, async ({ page }) => {
    const said = await channel(page)
    const server = await serve(page, { elements: [{ ...rectangle, x: 60, y: 200 }] })
    await page.setViewportSize({ width, height })
    await still(page)
    const box = (await shapes(page).first().boundingBox())!
    await page.mouse.click(box.x + 1, box.y + box.height / 2)
    await clickTool(page, 'Properties')
    const panel = page.getByRole('group', { name: 'Properties' })
    await expect(panel).toBeVisible()
    expect((await layout(page)).over).toEqual([])
    const field = panel.getByRole('textbox').first()
    await field.click()
    await field.fill('123')
    // Subscribed, and the read that follows connecting is over.
    await page.waitForTimeout(500)

    savedElsewhere(server.drawing, { elements: [...server.drawing.elements,
      // Inside the view, which opens on what is drawn.
      { ...rectangle, id: 'shape-9', x: 90, y: 220, width: 40, height: 30, order: 5 }] })
    said.tell()
    await expect(shapes(page)).toHaveCount(2)
    await expect(field).toHaveValue('123')
    await expect(field).toBeFocused()
  })
}

// The windows that came with the newer editor, on the Korean screen: nothing of theirs is left in English.
test('the properties window and the block editor speak Korean', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  const server = await serve(page)
  savedElsewhere(server.drawing, { elements: [placed], blocks: [{ id: 'block-1', name: '펌프',
    base: { x: 0, y: 0 }, elements: [part] }] as never })
  await page.reload()
  const box = (await shapes(page).first().boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 2)
  // Words of three letters or more in what can be read or is said of a control; file format names are the same in Korean, and the workflow's name is its own.
  const english = () => page.locator('.drawing-page').evaluate((root) => {
    const said = [(root as HTMLElement).innerText, ...[...root.querySelectorAll('[aria-label], [title], [placeholder]')]
      .filter((element) => element.checkVisibility({ visibilityProperty: true }))
      .flatMap((element) => ['aria-label', 'title', 'placeholder'].map((name) => element.getAttribute(name) ?? ''))].join('\n')
    return [...new Set(said.match(/[A-Za-z]{3,}/g) ?? [])].filter((word) => !['DXF', 'PDF', 'SVG', 'Press', 'line'].includes(word))
  })

  await clickTool(page, '속성')
  await expect(page.getByRole('group', { name: '속성' })).toBeVisible()
  expect(await english()).toEqual([])
  await clickTool(page, '속성')
  await page.getByRole('tab', { name: '블록·표' }).click()
  await page.getByRole('button', { name: '블록 편집' }).click()
  await expect(page.getByText('블록 편집: 펌프')).toBeVisible()
  expect(await english()).toEqual([])
})

test('a value typed in the properties window is saved on pressing the empty drawing', async ({ page }) => {
  const server = await serve(page, { elements: [{ ...rectangle }] })
  const box = (await shapes(page).first().boundingBox())!
  await page.mouse.click(box.x + 1, box.y + box.height / 2)
  await clickTool(page, 'Properties')
  const field = page.getByRole('group', { name: 'Properties' }).getByLabel('Width')
  await field.fill('123')
  expect(server.writes).toEqual([])

  // A corner of the drawing, where there is nothing.
  await still(page)
  const area = (await surface(page).boundingBox())!
  await page.mouse.click(area.x + 8, area.y + area.height - 8)

  await expect.poll(() => server.writes).toEqual(['PATCH'])
  await expect(saveState(page)).toHaveText('Saved')
  expect(JSON.stringify(server.drawing.elements[0])).toContain('123')
})

for (const language of ['en', 'ko'] as const) {
  test(`a wipeout, diameter and ordinate dimensions, a tolerance and a balloon leader are saved as version 7 and reopen (${language})`, async ({ page }) => {
    const ko = language === 'ko'
    if (ko) await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
    const server = await serve(page)
    const types = () => server.drawing.elements.map((element) => element.type).sort()
    const geometry = () => server.drawing.elements.map((element) => element.geometry as Record<string, unknown>)

    await clickTool(page, ko ? '원' : 'Circle')
    await press(page, 250, 250)
    await press(page, 310, 250)
    await clickTool(page, ko ? '가리기' : 'Wipeout')
    await press(page, 500, 150)
    await press(page, 620, 150)
    await press(page, 620, 240)
    await page.keyboard.press('Enter')
    await expect.poll(types).toEqual(['ellipse', 'wipeout'])

    await clickTool(page, ko ? '지름' : 'Diameter')
    await press(page, 310, 250)
    await press(page, 370, 190)
    await expect.poll(types).toEqual(['dimension', 'ellipse', 'wipeout'])
    await clickTool(page, ko ? '좌표 치수' : 'Ordinate')
    await press(page, 500, 320)
    await press(page, 500, 420)
    await expect.poll(types).toEqual(['dimension', 'dimension', 'ellipse', 'wipeout'])
    expect(geometry().map((one) => one.kind).filter(Boolean).sort()).toEqual(['diameter', 'ordinate'])

    await clickTool(page, ko ? '선택' : 'Select')
    await clickTool(page, ko ? '치수 스타일' : 'Dimension styles')
    const panel = page.getByRole('group', { name: ko ? '치수 스타일' : 'Dimension styles' })
    await panel.getByLabel(ko ? '이름' : 'Name').fill('Fit')
    await panel.getByLabel(ko ? '공차 +' : 'Tolerance +').fill('0.1')
    await panel.getByLabel(ko ? '공차 −' : 'Tolerance −').fill('0.1')
    await panel.getByRole('button', { name: ko ? '스타일 저장' : 'Save style' }).click()
    const diameter = shapes(page).locator('text').filter({ hasText: '⌀' })
    await still(page)
    await diameter.click()
    await panel.getByRole('button', { name: ko ? '선택에 적용' : 'Apply to selection' }).click()
    await expect(diameter).toHaveText(/±0\.1/)
    const status = page.getByRole('status', { name: ko ? '저장 상태' : 'Save state' })
    await expect(status).toHaveText(ko ? '저장됨' : 'Saved')
    await expect.poll(() => server.drawing.schemaVersion).toBe(7)
    await clickTool(page, ko ? '지시선' : 'Leader')
    await press(page, 700, 400)
    await press(page, 800, 330)
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: ko ? '지시선 글' : 'Note' }).fill('7')
    await page.keyboard.press('Control+Enter')
    const leader = () => server.drawing.elements.find((element) => element.type === 'leader') as unknown as
      { geometry: { frame?: string; balloon?: boolean; branches?: unknown[] }; [key: string]: unknown } | undefined
    await expect.poll(() => leader()?.type).toBe('leader')
    await clickTool(page, ko ? '선택' : 'Select')
    await still(page)
    await shapes(page).locator('text').filter({ hasText: /^7$/ }).click()
    await page.getByRole('checkbox', { name: ko ? '풍선' : 'Balloon' }).check()
    await page.getByRole('button', { name: ko ? '적용' : 'Apply', exact: true }).click()
    await expect.poll(() => leader()?.geometry.frame).toBe('circle')
    await page.getByRole('button', { name: ko ? '선 더하기' : 'Add line' }).click()
    await press(page, 700, 470)
    await press(page, 700, 540)
    await page.keyboard.press('Enter')
    // Three arrowheads: the leader's own line and two more.
    await expect.poll(() => leader()?.geometry.branches?.length).toBe(2)
    await expect(page.getByRole('button', { name: ko ? '선 빼기' : 'Remove line' })).toBeVisible()
    await expect(status).toHaveText(ko ? '저장됨' : 'Saved')
    const written = JSON.stringify(server.drawing)
    const writes = server.writes.length

    await page.reload()
    await expect(shapes(page)).toHaveCount(5)
    await expect(diameter).toHaveText(/±0\.1/)
    await expect(status).toHaveText(ko ? '저장됨' : 'Saved')
    expect(server.writes.length).toBe(writes)
    expect(JSON.stringify(server.drawing)).toBe(written)
  })
}

for (const width of [1280, 390]) {
  test(`in the dark theme a wipeout is the ground's colour on screen and white in the SVG file (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.addInitScript(() => localStorage.setItem('flowmat-theme-mode', 'dark'))
    await serve(page, { elements: [{ ...rectangle, id: 'shape-1', type: 'wipeout', x: 0, y: 0, width: 100, height: 60,
      geometry: { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }], frame: true } }] })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const fill = (selector: string) => surface(page).locator(selector).first()
      .evaluate((node) => getComputedStyle(node).fill)
    const ground = await surface(page).evaluate((svg) => getComputedStyle(svg.closest('.drawing-page')!).getPropertyValue('--bg'))
    expect(ground.trim()).toBe('#16171d')
    expect(await fill('[data-element-id="shape-1"] polygon, polygon[data-element-id="shape-1"]')).toBe('rgb(22, 23, 29)')

    await clickTool(page, 'Print')
    const svg = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Save SVG' }).click()
    const file = await readFile(await (await svg).path(), 'utf8')
    expect(file).toMatch(/<polygon[^>]*fill="#ffffff"/)
    expect(file).not.toContain('var(--')
  })
}
