import { expect, test, type Page } from '@playwright/test'
import { anchorAt, toElementId } from '@dev-forge-regime/flowmat-editor'
import { backendDtoToEditorDocument } from '../src/entities/editor-document/model/editorDocumentBackendAdapter'
import { draftingDrawingDto } from '../src/entities/editor-document/model/draftingDrawing.fixture'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * The workflow canvas on a drawing made in the drawing screen (dimensions, blocks, layers, units), against a mocked API:
 * it draws them, edits only the plain shapes, and saves element changes that leave everything else alone.
 */
const workflow = { workflowId: 'wf-cad', projectId: 'prj-e2e', workflowName: 'Layout', workflowDesc: null,
  workflowType: 'standard', workflowStatus: 'draft' }

test.use({ viewport: { width: 1440, height: 1000 } })

/** The fixture's elements spread out in two rows, so each can be pressed, with filled shapes to press inside. */
function drawing() {
  const dto = draftingDrawingDto()
  dto.schemaVersion = 7
  dto.elements.push({ ...dto.elements[1], id: 'table-9', type: 'table', order: 9, width: 90, height: 40,
    geometry: { columns: [90], rows: [20, 20], cells: [{ row: 0, col: 0, text: 'BOM' }] } })
  dto.elements.push({ ...dto.elements[1], id: 'leader-8', type: 'leader', order: 8,
    geometry: { points: [{ x: 0, y: 40 }, { x: 60, y: 0 }], text: 'M8' } })
  dto.elements.push({ ...dto.elements[1], id: 'wipeout-10', type: 'wipeout', order: 10, width: 70, height: 40,
    geometry: { points: [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 40 }], frame: true } })
  dto.elements = dto.elements.map((element, index) => ({
    ...element,
    x: 80 + (index % 4) * 180,
    y: 80 + Math.floor(index / 4) * 140,
    style: element.type === 'rectangle' ? { ...(element.style as object), fill: '#dbeafe' } : element.style,
  }))
  return dto
}

interface Patch { changes: Array<{ element?: { id: string }; deleteId?: string; baseVersion?: number }> }

async function open(page: Page, given = drawing()) {
  let dto = given
  const patches: Patch[] = []
  const otherWrites: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'PATCH' && pathname === '/api/workflows/wf-cad/editor-document/elements') {
      const body = request.postDataJSON() as Patch & { changes: Array<{ element?: typeof dto.elements[number] }> }
      patches.push(body)
      for (const change of body.changes as Array<{ element?: typeof dto.elements[number]; deleteId?: string }>) {
        const id = change.element?.id ?? change.deleteId
        const rest = dto.elements.filter((element) => element.id !== id)
        dto = { ...dto, version: dto.version + 1,
          elements: change.element ? [...rest, { ...change.element, version: 100, versionNonce: 1 }] : rest }
      }
      return ok(route, dto)
    }
    if (request.method() !== 'GET') {
      if (!pathname.includes('/presence')) otherWrites.push(`${request.method()} ${pathname}`)
      return route.fulfill({ status: 404, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: `Unmocked ${request.method()} ${pathname}` }) })
    }
    if (pathname === '/api/workflows/wf-cad/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [], processIos: [], connections: [], annotations: [],
        currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-cad/editor-document') return ok(route, dto)
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-cad')
  await expect(shape(page, 'shape-1')).toBeVisible({ timeout: 15_000 })
  await page.keyboard.press('v')
  return { patches, otherWrites }
}

const shape = (page: Page, id: string) => page.locator(`.flowmat-workspace-editor-layer [data-element-id="${id}"]`).first()

async function drag(page: Page, id: string, dx: number, dy: number) {
  const box = await shape(page, id).boundingBox()
  if (!box) throw new Error(`${id} is not drawn`)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 6 })
  await page.mouse.up()
}

test('draws dimensions, polylines and blocks, and leaves hidden layers out', async ({ page }) => {
  await open(page)
  await expect(shape(page, 'shape-2')).toContainText('W')
  await expect(shape(page, 'shape-3').locator('path')).toBeVisible()
  await expect(shape(page, 'insert-4').locator('ellipse')).toBeVisible()
  await expect(shape(page, 'shape-6')).toBeVisible()
  await expect(shape(page, 'shape-5')).toHaveCount(0)
  await expect(shape(page, 'leader-8')).toContainText('M8')
  await expect(shape(page, 'table-9')).toContainText('BOM')
  await expect(shape(page, 'wipeout-10')).toBeVisible()
})

test('moving and deleting a shape sends only that shape, and drawing content cannot be picked', async ({ page }) => {
  const { patches, otherWrites } = await open(page)

  await drag(page, 'shape-1', 40, 24)
  await expect.poll(() => patches.length).toBe(1)
  expect(patches[0].changes).toHaveLength(1)
  expect(patches[0].changes[0].element).toMatchObject({ id: 'shape-1', layerId: 'walls', tag: 'A-1' })

  // A dimension, a block and a shape on a locked layer take no press: Delete then has nothing to delete.
  await page.keyboard.press('Escape')
  for (const id of ['shape-2', 'insert-4', 'shape-6', 'leader-8', 'table-9', 'wipeout-10']) {
    const box = await shape(page, id).boundingBox()
    if (!box) throw new Error(`${id} is not drawn`)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.press('Delete')
  }

  await drag(page, 'shape-7', 0, 24)
  await expect.poll(() => patches.length).toBe(2)
  expect(patches[1].changes.map((change) => change.element?.id ?? change.deleteId)).toEqual(['shape-7'])
  await page.keyboard.press('Delete')
  await expect.poll(() => patches.length).toBe(3)
  expect(patches[2].changes).toEqual([{ deleteId: 'shape-7', baseVersion: 100 }])
  expect(otherWrites).toEqual([])
  await expect(shape(page, 'shape-2')).toBeVisible()
})

test('moving a shape takes the dimension that hangs on it along, in one save and one undo', async ({ page }) => {
  const given = drawing()
  // The dimension measures the top of shape-7, from corner to corner.
  const box = given.elements.find((element) => element.id === 'shape-7')!
  const corners = [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y }]
  const document = backendDtoToEditorDocument(given)
  const [from, to] = corners.map((corner) => anchorAt(document, toElementId('shape-7'), corner)!)
  const dimension = given.elements.find((element) => element.id === 'shape-2')!
  Object.assign(dimension, { x: box.x, y: box.y, width: box.width, height: 1,
    geometry: { ...dimension.geometry, from: { x: 0, y: 0 }, to: { x: box.width, y: 0 }, text: undefined,
      anchors: { from, to } } })
  const { patches, otherWrites } = await open(page, given)
  const ids = (patch: Patch) => patch.changes.map((change) => change.element?.id).sort()

  await drag(page, 'shape-7', 0, 48)
  await expect.poll(() => patches.length).toBe(1)
  expect(ids(patches[0])).toEqual(['shape-2', 'shape-7'])

  await page.keyboard.press('Control+z')
  await expect.poll(() => patches.length).toBe(2)
  expect(ids(patches[1])).toEqual(['shape-2', 'shape-7'])
  expect(patches[1].changes.map((change) => (change.element as unknown as { y: number }).y)).toEqual(
    expect.arrayContaining([box.y]))
  expect(otherWrites).toEqual([])
})

for (const width of [1280, 390]) {
  test(`in the dark theme the canvas draws light lines and a wipeout in its own colour (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript(() => localStorage.setItem('flowmat-theme-mode', 'dark'))
    await open(page)
    const paint = (id: string, tag: string, what: 'fill' | 'stroke') => shape(page, id).evaluate((node, [name, key]) =>
      getComputedStyle(node.matches(name) ? node : node.querySelector(name)!)[key as 'fill' | 'stroke'], [tag, what])
    const ground = await page.locator('.workspace-canvas').first()
      .evaluate((node) => getComputedStyle(node).backgroundColor)
    expect(ground).toBe('rgb(26, 27, 34)')
    // React Flow paints nothing of its own over it.
    await expect(page.locator('.workspace-canvas .react-flow').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(page.locator('.react-flow__background').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    expect(await paint('wipeout-10', 'polygon', 'fill')).toBe(ground)
    const heading = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.color = 'var(--text-h)'
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    })
    expect(await paint('shape-2', 'line', 'stroke')).toBe(heading)
  })
}
