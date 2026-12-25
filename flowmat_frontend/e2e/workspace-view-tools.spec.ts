import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * archify's view tools on the workspace canvas against a mocked API: the Semantic Radar opened from MAP, the Live and
 * Still motion control, the presentation stage, moving the Semantic Passport, the export menu, and the reading panels
 * sitting over the canvas. Mix → Bake → Cool, Bake → Pack, and Wash on its own; Bake is equipment, Cool storage, Pack an output.
 */
const workflow = { workflowId: 'wf-view', projectId: 'prj-e2e', workflowName: 'Bakery line', workflowDesc: null,
  workflowType: 'standard', workflowStatus: 'draft' }
const node = (processId: string, processName: string, posX: number, posY: number, nodeType = 'process') => ({ processId,
  projectId: 'prj-e2e', workflowId: 'wf-view', processName, processType: 'process', nodeType, processStatus: 'ready',
  colorScheme: 'slate', posX, posY, width: 150, height: 72, processDesc: null, version: 1, versionNonce: 1 })
const connection = (connectionId: string, fromProcessId: string, toProcessId: string) => ({ connectionId, projectId: 'prj-e2e',
  workflowId: 'wf-view', fromProcessId, toProcessId, fromIoId: null, toIoId: null, sourceHandle: 'out-default',
  targetHandle: 'in-default', connectionType: 'material_flow', connectionLabel: null, flowRate: null, unit: null, delayTimeSec: 0,
  lossRate: 0, priority: 1, conditionExpr: null, capacity: null, failurePolicy: 'stop', defaultRoute: false, splitKind: null,
  splitValue: null, version: 1, versionNonce: 1 })

// Room for the passport, which lists every connection, to move inside the canvas below the ribbon.
test.use({ viewport: { width: 1440, height: 1000 } })

async function openBakery(page: Page, address = '') {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: `Unmocked ${request.method()} ${pathname}` }) })
    }
    if (pathname === '/api/workflows/wf-view/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [node('proc-mix', 'Mix', 80, 120),
        node('proc-bake', 'Bake', 380, 120, 'equipment'), node('proc-cool', 'Cool', 680, 40, 'storage'),
        node('proc-pack', 'Pack', 680, 240, 'output'), node('proc-wash', 'Wash', 80, 360)], processIos: [],
        connections: [connection('conn-mb', 'proc-mix', 'proc-bake'), connection('conn-bc', 'proc-bake', 'proc-cool'),
          connection('conn-bp', 'proc-bake', 'proc-pack')], annotations: [], currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-view/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/prj-e2e/workflows/wf-view${address}`)
  await expect(page.locator('.react-flow__edge')).toHaveCount(3, { timeout: 15_000 })
  // The page opens with the Process tool; the Pointer keeps clicks on the canvas from adding processes.
  await page.keyboard.press('v')
}

const processNode = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const hashOf = (page: Page) => new URL(page.url()).hash
const searchOf = (page: Page) => new URL(page.url()).search
const viewControls = (page: Page) => page.getByRole('toolbar', { name: 'Diagram view controls' })
const passport = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const radar = (page: Page) => page.getByRole('region', { name: 'Semantic radar' })
const cameraOf = (page: Page) => page.locator('.react-flow__viewport').evaluate((element) => getComputedStyle(element).transform)

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('not laid out')
  return box
}

async function dragBy(page: Page, handle: Locator, dx: number, dy: number, at?: { x: number; y: number }) {
  const box = await boxOf(handle)
  const x = box.x + (at?.x ?? box.width / 2)
  const y = box.y + (at?.y ?? box.height / 2)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 6 })
  await page.mouse.up()
}

test('MAP opens a semantic radar that reads a process, steers the camera and moves aside', async ({ page }) => {
  await openBakery(page)
  const map = viewControls(page).getByRole('button', { name: 'Open semantic radar' })
  await map.click()
  await expect(map).toHaveAttribute('aria-expanded', 'true')
  const status = radar(page).locator('.overview-map-copy small')
  await expect(status).toHaveText('5 processes · full map')
  await expect(radar(page).getByRole('button', { name: /from Semantic Radar$/ })).toHaveCount(5)
  await expect(radar(page).locator('[data-radar-node-id="proc-bake"]')).toHaveAttribute('data-kind', 'cloud')
  await expect(radar(page).locator('[data-radar-node-id="proc-pack"]')).toHaveAttribute('data-kind', 'success')

  // A process picked on the radar is read, and marked there.
  await radar(page).getByRole('button', { name: 'Focus Bake from Semantic Radar' }).click()
  await expect(passport(page, 'Bake')).toBeVisible()
  await expect.poll(() => hashOf(page)).toBe('#focus=proc-bake')
  await expect(radar(page).locator('[data-radar-node-id="proc-bake"]')).toHaveAttribute('data-radar-active', 'true')

  // A click on the radar moves the camera there; so do the arrow keys.
  const surface = radar(page).getByRole('group', { name: /^Diagram overview/ })
  let camera = await cameraOf(page)
  const area = await boxOf(surface)
  await page.mouse.click(area.x + 6, area.y + 6)
  await expect.poll(() => cameraOf(page)).not.toBe(camera)
  await expect(status).toHaveText(/^5 processes · \d+% viewport$/)
  camera = await cameraOf(page)
  await surface.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => cameraOf(page)).not.toBe(camera)

  // Its head moves it somewhere else on the canvas.
  const before = await boxOf(radar(page))
  await dragBy(page, radar(page).locator('.overview-map-head'), -220, -160, { x: 24, y: 12 })
  await expect(radar(page)).toHaveAttribute('data-manual-placement', 'true')
  const after = await boxOf(radar(page))
  expect(after.x).toBeLessThan(before.x - 150)
  expect(after.y).toBeLessThan(before.y - 100)

  // Esc on the radar closes it and gives MAP the focus back; the reading stays.
  await surface.focus()
  await page.keyboard.press('Escape')
  await expect(radar(page)).toHaveCount(0)
  await expect(map).toBeFocused()
  await expect(passport(page, 'Bake')).toBeVisible()

  // The radar and the lens take turns, and M opens the radar where it was left.
  await page.keyboard.press('m')
  await expect(radar(page)).toHaveAttribute('data-manual-placement', 'true')
  await viewControls(page).getByRole('button', { name: 'Open semantic lens' }).click()
  await expect(page.getByRole('dialog', { name: 'Compare process kinds' })).toBeVisible()
  await expect(radar(page)).toHaveCount(0)
  await page.keyboard.press('m')
  await expect(radar(page)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Compare process kinds' })).toHaveCount(0)
})

test('Still stops the canvas animating, is remembered, and pauses a playing route journey', async ({ page }) => {
  await openBakery(page, '#route=proc-mix~proc-pack')
  const live = viewControls(page).getByRole('button', { name: 'Pause motion' })
  await expect(live).toHaveAttribute('aria-pressed', 'true')
  await expect(live).toHaveText('LIVE')
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'live')
  await expect.poll(() => processNode(page, 'proc-mix').evaluate((element) => getComputedStyle(element).transitionDuration))
    .not.toBe('0s')

  const journey = page.getByRole('group', { name: 'Route journey controls' })
  await journey.getByRole('button', { name: 'Play route journey' }).click()
  await expect(journey.getByRole('button', { name: 'Pause route journey' })).toHaveAttribute('aria-pressed', 'true')

  await live.click()
  const still = viewControls(page).getByRole('button', { name: 'Resume motion' })
  await expect(still).toHaveAttribute('aria-pressed', 'false')
  await expect(still).toHaveText('STILL')
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'still')
  await expect(journey.getByRole('button', { name: /^(Play|Replay) route journey$/ })).toHaveAttribute('aria-pressed', 'false')
  await expect(processNode(page, 'proc-mix')).toHaveCSS('transition-duration', '0s')

  // The choice is this browser's: a reload keeps it.
  await page.reload()
  await expect(viewControls(page).getByRole('button', { name: 'Resume motion' })).toHaveText('STILL', { timeout: 15_000 })
  await viewControls(page).getByRole('button', { name: 'Resume motion' }).click()
  await expect(viewControls(page).getByRole('button', { name: 'Pause motion' })).toHaveText('LIVE')
})

test('the system\'s reduced-motion preference keeps the canvas still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openBakery(page)
  const control = viewControls(page).getByRole('button', { name: 'Motion paused by reduced-motion preference' })
  await expect(control).toBeDisabled()
  await expect(control).toHaveText('STILL')
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'still')
})

test('the presentation stage gives the canvas the window, stays in the link and ends with F or Esc', async ({ page }) => {
  await openBakery(page, '#focus=proc-bake')
  const canvasBefore = await boxOf(page.locator('.workspace-canvas'))
  await viewControls(page).getByRole('button', { name: 'Enter presentation stage' }).click()
  await expect.poll(() => searchOf(page)).toBe('?present=1')
  expect(hashOf(page)).toBe('#focus=proc-bake')
  await expect(page.locator('.ribbon')).toBeHidden()
  await expect(page.locator('.workspace-panel--left')).toBeHidden()
  await expect(page.locator('.workspace-panel--right')).toBeHidden()
  await expect(passport(page, 'Bake')).toBeVisible()
  const exit = viewControls(page).getByRole('button', { name: 'Exit presentation stage' })
  await expect(exit).toHaveAttribute('aria-pressed', 'true')
  const viewport = page.viewportSize()!
  await expect.poll(async () => (await boxOf(page.locator('.workspace-canvas'))).width).toBe(viewport.width)
  expect((await boxOf(page.locator('.workspace-canvas'))).height).toBeGreaterThan(canvasBefore.height)

  // A link opens on the stage; F leaves it and comes back.
  await page.reload()
  await expect(exit).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.ribbon')).toBeHidden()
  await page.keyboard.press('v')
  await page.keyboard.press('f')
  await expect.poll(() => searchOf(page)).toBe('')
  await expect(page.locator('.ribbon')).toBeVisible()
  await page.keyboard.press('f')
  await expect.poll(() => searchOf(page)).toBe('?present=1')
  await expect(page.locator('.ribbon')).toBeHidden()

  // Esc stops reading first, as in archify, and only then ends the stage.
  await page.keyboard.press('Escape')
  await expect(passport(page, 'Bake')).toHaveCount(0)
  expect(searchOf(page)).toBe('?present=1')
  await page.keyboard.press('Escape')
  await expect.poll(() => searchOf(page)).toBe('')
  await expect(page.locator('.ribbon')).toBeVisible()
})

test('the passport moves by its handle, stays put from one process to the next and goes back with Home', async ({ page }) => {
  await openBakery(page)
  await processNode(page, 'proc-bake').click({ position: { x: 24, y: 18 } })
  const bake = passport(page, 'Bake')
  const handle = bake.getByRole('button', { name: /^Move semantic passport/ })
  const home = await boxOf(bake)

  await dragBy(page, handle, 180, 60)
  await expect(bake).toHaveAttribute('data-manual-placement', 'true')
  const moved = await boxOf(bake)
  expect(Math.round(moved.x - home.x)).toBe(180)
  expect(Math.round(moved.y - home.y)).toBe(60)

  // Following a connection opens the next process's passport where this one was.
  await bake.getByRole('button', { name: /Cool/ }).first().click()
  const cool = passport(page, 'Cool')
  await expect(cool).toBeVisible()
  expect(Math.round((await boxOf(cool)).x)).toBe(Math.round(moved.x))

  // The arrow keys nudge it (Shift for small steps), Esc during a drag puts it back, and Home resets it.
  const coolHandle = cool.getByRole('button', { name: /^Move semantic passport/ })
  await coolHandle.focus()
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => Math.round((await boxOf(cool)).x)).toBe(Math.round(moved.x) - 16)
  await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(async () => Math.round((await boxOf(cool)).y)).toBe(Math.round(moved.y) - 4)
  const kept = await boxOf(cool)
  const grip = await boxOf(coolHandle)
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + 120, grip.y + 90, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(async () => Math.round((await boxOf(cool)).x)).toBe(Math.round(kept.x))
  await expect(cool).toBeVisible()
  await coolHandle.focus()
  await page.keyboard.press('Home')
  await expect(cool).not.toHaveAttribute('data-manual-placement', 'true')
  expect(Math.round((await boxOf(cool)).x)).toBe(Math.round(home.x))
})

test('pointing at or focusing a process previews its neighbours until something is read', async ({ page }) => {
  await openBakery(page)
  const edge = (id: string) => page.locator(`.react-flow__edge[data-id="${id}"]`)
  // A resting pointer previews Bake with what it connects to; the address keeps nothing.
  await processNode(page, 'proc-bake').hover({ position: { x: 24, y: 18 } })
  await expect(processNode(page, 'proc-bake')).toHaveClass(/reading-origin/)
  await expect(processNode(page, 'proc-mix')).toHaveClass(/reading-on/)
  await expect(processNode(page, 'proc-pack')).toHaveClass(/reading-on/)
  await expect(processNode(page, 'proc-wash')).toHaveClass(/reading-dim/)
  await expect(edge('conn-bc')).toHaveClass(/reading-on/)
  expect(hashOf(page)).toBe('')
  // Leaving it ends the preview; another process previews its own.
  await page.mouse.move(4, 4)
  await expect(page.locator('.reading-dim')).toHaveCount(0)
  await processNode(page, 'proc-wash').hover({ position: { x: 24, y: 18 } })
  await expect(processNode(page, 'proc-mix')).toHaveClass(/reading-dim/)

  // A selected process holds the canvas: pointing elsewhere previews nothing.
  await processNode(page, 'proc-bake').click({ position: { x: 24, y: 18 } })
  await expect(passport(page, 'Bake')).toBeVisible()
  await processNode(page, 'proc-cool').hover({ position: { x: 24, y: 18 } })
  await expect(page.locator('.reading-dim')).toHaveCount(0)
  await page.mouse.move(4, 4)
  await page.keyboard.press('Escape')
  await expect(passport(page, 'Bake')).toHaveCount(0)

  // The keyboard's preview is announced, and Enter opens the process. Bake still has the focus from the click above, and
  // focusing it again would fire nothing, so the step would test only what the click left behind: move the focus off it
  // first, then onto it.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await expect(page.locator('.intent-trace-status')).toHaveText('')
  await processNode(page, 'proc-bake').focus()
  await expect(page.locator('.intent-trace-status'))
    .toHaveText('Bake. 2 outgoing, 1 incoming. 3 connections. Press Enter for details.')
  await expect(processNode(page, 'proc-wash')).toHaveClass(/reading-dim/)
  await page.keyboard.press('Enter')
  await expect(passport(page, 'Bake')).toBeVisible()
  await expect(page.locator('.reading-dim')).toHaveCount(0)
})

test('INDEX lists every process by kind, previews one, reads it and follows what the canvas previews', async ({ page }) => {
  await openBakery(page)
  const indexButton = viewControls(page).getByRole('button', { name: 'Open process index' })
  await indexButton.click()
  await expect(indexButton).toHaveAttribute('aria-expanded', 'true')
  const index = page.getByRole('region', { name: 'Process index' })
  await expect(index.locator('.process-index-head')).toContainText('5 processes')
  // Grouped by kind in palette order, each kind with its count.
  await expect(index.getByRole('group')).toHaveCount(4)
  await expect(index.locator('.process-index-heading')).toHaveText([/Process\s*2/, /Equipment\s*1/, /Storage\s*1/, /Output\s*1/])
  await expect(index.locator('.process-index-item strong')).toHaveText(['Mix', 'Wash', 'Bake', 'Cool', 'Pack'])

  // Pointing at an entry previews that process with its neighbours, as on the canvas; leaving it ends the preview.
  const bake = index.locator('[data-index-process="proc-bake"]')
  await bake.hover()
  await expect(processNode(page, 'proc-bake')).toHaveClass(/reading-origin/)
  await expect(processNode(page, 'proc-wash')).toHaveClass(/reading-dim/)
  await index.locator('.process-index-head').hover()
  await expect(page.locator('.reading-dim')).toHaveCount(0)

  // Pointing at a process on the canvas marks its entry.
  await processNode(page, 'proc-cool').hover({ position: { x: 24, y: 18 } })
  await expect(index.locator('[data-index-process="proc-cool"]')).toHaveAttribute('data-previewing', 'true')
  await page.mouse.move(4, 4)

  // Choosing an entry reads the process; the index stays open with it marked current.
  await bake.click()
  await expect(passport(page, 'Bake')).toBeVisible()
  expect(hashOf(page)).toBe('#focus=proc-bake')
  await expect(bake).toHaveAttribute('aria-current', 'true')
  await expect(index).toBeVisible()

  // The arrows move between entries, and Esc closes the index.
  await bake.focus()
  await page.keyboard.press('ArrowDown')
  await expect(index.locator('[data-index-process="proc-cool"]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(index).toHaveCount(0)
  await expect(indexButton).toHaveAttribute('aria-expanded', 'false')
})

test('E opens the export menu: SVG in three themes, a PNG to save and a PNG to copy', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openBakery(page)
  const status = page.locator('.export-status')
  const exportButton = viewControls(page).getByRole('button', { name: 'Export diagram' })
  await expect(exportButton).toHaveAttribute('aria-expanded', 'false')

  // E opens it with the first output focused; the arrow keys move between them and Esc gives the button the focus back.
  await page.keyboard.press('Escape')
  await page.keyboard.press('e')
  const menu = page.getByRole('menu', { name: 'Export diagram' })
  await expect(menu.getByRole('menuitem')).toHaveText([/^PNG to clipboard/, /^PNG/, /^SVG · Light/, /^SVG · Dark/, /^SVG · Auto/,
    /^Route share card/, /^Reach share card/, /^WebM · 6 seconds/])
  // Nothing is being read, so neither card can be made: they are passed over by the arrow keys.
  await expect(menu.getByRole('menuitem', { name: /^Route share card/ })).toBeDisabled()
  await expect(menu.getByRole('menuitem', { name: /^Reach share card/ })).toBeDisabled()
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await expect(exportButton).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(menu.getByRole('menuitem', { name: /^WebM · 6 seconds/ })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(menu.getByRole('menuitem', { name: /^SVG · Auto/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(exportButton).toBeFocused()

  // A dark SVG: the workflow in dark colours, named for its theme.
  await exportButton.click()
  const darkDownload = page.waitForEvent('download')
  await menu.getByRole('menuitem', { name: /^SVG · Dark/ }).click()
  const dark = await darkDownload
  expect(dark.suggestedFilename()).toBe('Bakery line-dark.svg')
  const darkSvg = await readFile(await dark.path(), 'utf8')
  expect(darkSvg).toContain('fill="#0b1120"')
  expect(darkSvg).toContain('>Bake</text>')
  await expect(status).toHaveText('Downloaded SVG · Dark')
  await expect(menu).toHaveCount(0)

  // Auto follows the viewer's setting; the light one keeps the plain name the ribbon has always used.
  await exportButton.click()
  const autoDownload = page.waitForEvent('download')
  await menu.getByRole('menuitem', { name: /^SVG · Auto/ }).click()
  const autoSvg = await readFile(await (await autoDownload).path(), 'utf8')
  expect(autoSvg).toContain('@media (prefers-color-scheme: dark)')

  // The PNG goes to the clipboard as a picture.
  await exportButton.click()
  await menu.getByRole('menuitem', { name: /^PNG to clipboard/ }).click()
  await expect(status).toHaveText('Copied PNG to clipboard', { timeout: 15_000 })
  expect(await page.evaluate(async () => (await navigator.clipboard.read())[0]?.types ?? [])).toContain('image/png')

  // Where the browser cannot write a picture to the clipboard, it says so.
  await page.evaluate(() => { Reflect.deleteProperty(window, 'ClipboardItem') })
  await page.keyboard.press('e')
  await menu.getByRole('menuitem', { name: /^PNG to clipboard/ }).click()
  await expect(status).toHaveText('Clipboard image write not supported by this browser')

  // Opening the style menu closes the export menu: only one sits above the view controls.
  await exportButton.click()
  await viewControls(page).getByRole('button', { name: /Choose visual style$/ }).click()
  await expect(menu).toHaveCount(0)
  await expect(page.getByRole('menu', { name: 'Visual style' })).toBeVisible()
})

/** Width and height of a PNG, from its header. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

test('a route and a reach each export a share card, and only while they are being read', async ({ page }) => {
  await openBakery(page, '#route=proc-mix~proc-pack')
  const status = page.locator('.export-status')
  const exportButton = viewControls(page).getByRole('button', { name: 'Export diagram' })
  const menu = page.getByRole('menu', { name: 'Export diagram' })
  const routeCard = menu.getByRole('menuitem', { name: /^Route share card/ })
  const reachCard = menu.getByRole('menuitem', { name: /^Reach share card/ })
  await expect(processNode(page, 'proc-pack')).toHaveClass(/reading-on/, { timeout: 15_000 })

  // A route is being read: its card can be made, the reach card says what it needs.
  await exportButton.click()
  await expect(routeCard).toBeEnabled()
  await expect(routeCard).toContainText('The path being read, on one card')
  await expect(reachCard).toBeDisabled()
  await expect(reachCard).toContainText('Trace upstream or downstream of a process first')
  // The arrow keys reach the route card and pass over the reach card.
  await page.keyboard.press('ArrowUp')
  await expect(menu.getByRole('menuitem', { name: /^WebM · 6 seconds/ })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(routeCard).toBeFocused()
  const routeDownload = page.waitForEvent('download')
  await page.keyboard.press('Enter')
  const route = await routeDownload
  expect(route.suggestedFilename()).toBe('Bakery line-route-share-card.png')
  // The card is drawn at twice its 1200 by 630, so it stays sharp where it is pasted.
  expect(pngSize(await readFile(await route.path()))).toEqual({ width: 2400, height: 1260 })
  await expect(status).toHaveText('Downloaded route share card')
  await expect(menu).toHaveCount(0)
  // Exporting leaves the reading as it was.
  expect(hashOf(page)).toBe('#route=proc-mix~proc-pack')
  await expect(processNode(page, 'proc-pack')).toHaveClass(/reading-on/)

  // A downstream trace: the reach card, named for its direction.
  await page.goto('/projects/prj-e2e/workflows/wf-view#focus=proc-bake&reach=downstream')
  await page.reload()
  await expect(processNode(page, 'proc-cool')).toHaveClass(/reading-on/, { timeout: 15_000 })
  await exportButton.click()
  await expect(routeCard).toBeDisabled()
  await expect(reachCard).toBeEnabled()
  const reachDownload = page.waitForEvent('download')
  await reachCard.click()
  const reach = await reachDownload
  expect(reach.suggestedFilename()).toBe('Bakery line-downstream-reach-share-card.png')
  expect(pngSize(await readFile(await reach.path()))).toEqual({ width: 2400, height: 1260 })
  await expect(status).toHaveText('Downloaded reach share card')
})

test('the motion export records six seconds of the flow as a WebM', async ({ page }) => {
  await openBakery(page)
  const status = page.locator('.export-status')
  const exportButton = viewControls(page).getByRole('button', { name: 'Export diagram' })
  const menu = page.getByRole('menu', { name: 'Export diagram' })
  await exportButton.click()
  const motion = menu.getByRole('menuitem', { name: /^WebM · 6 seconds/ })
  await expect(motion).toContainText('A signal runs along each connection in flow order')

  // The clip is recorded in real time; the note stays while it records.
  const download = page.waitForEvent('download', { timeout: 20_000 })
  const started = Date.now()
  await motion.click()
  await expect(status).toHaveText('Recording 6 seconds of motion…')
  await page.waitForTimeout(4_500)
  await expect(status).toHaveText('Recording 6 seconds of motion…')
  const clip = await download
  expect(Date.now() - started).toBeGreaterThan(5_500)
  expect(clip.suggestedFilename()).toBe('Bakery line.webm')
  const bytes = await readFile(await clip.path())
  // A WebM file starts with the EBML header and names its document type.
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  expect(bytes.subarray(0, 64).toString('latin1')).toContain('webm')
  expect(bytes.length).toBeGreaterThan(10_000)
  await expect(status).toHaveText('Downloaded WebM')
})

test('the motion export is passed over where the browser cannot record video', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'MediaRecorder') })
  await openBakery(page)
  await viewControls(page).getByRole('button', { name: 'Export diagram' }).click()
  const motion = page.getByRole('menu', { name: 'Export diagram' }).getByRole('menuitem', { name: /^WebM · 6 seconds/ })
  await expect(motion).toBeDisabled()
  await expect(motion).toContainText('This browser cannot record video')
})

test('the style menu tries archify\'s four looks on the canvas for this visit, and S cycles them', async ({ page }) => {
  await openBakery(page)
  const canvas = page.locator('.workspace-canvas-viewport')
  const line = page.locator('.react-flow__edge[data-id="conn-mb"] .react-flow__edge-path')
  const cool = page.locator('.react-flow__node[data-id="proc-cool"] .canvas-node')
  await expect(canvas).toHaveAttribute('data-preset', 'classic')

  // The menu lists the looks with the current one checked and focused; the arrow keys and Enter choose another.
  const style = viewControls(page).getByRole('button', { name: 'Visual style: Classic. Choose visual style' })
  await style.click()
  await expect(style).toHaveAttribute('aria-expanded', 'true')
  const menu = page.getByRole('menu', { name: 'Visual style' })
  await expect(menu.getByRole('menuitemradio')).toHaveText([/^Classic/, /^Signal Flow/, /^Blueprint/, /^Editorial/])
  await expect(menu.getByRole('menuitemradio', { name: /^Classic/ })).toHaveAttribute('aria-checked', 'true')
  await expect(menu.getByRole('menuitemradio', { name: /^Classic/ })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  await expect(canvas).toHaveAttribute('data-preset', 'blueprint')
  await expect(viewControls(page).getByRole('button', { name: 'Visual style: Blueprint. Choose visual style' })).toBeFocused()
  // Blueprint: a drafting grid and square corners.
  await expect(page.locator('.react-flow__background path').first()).toBeAttached()
  await expect(page.locator('.react-flow__background circle')).toHaveCount(0)
  await expect(cool).toHaveCSS('border-radius', '4px')

  // S cycles: Editorial's clean page, Classic, then Signal Flow, whose lines run while motion is Live.
  await page.keyboard.press('s')
  await expect(canvas).toHaveAttribute('data-preset', 'editorial')
  await expect(page.locator('.react-flow__background')).toHaveCount(0)
  await page.keyboard.press('s')
  await expect(canvas).toHaveAttribute('data-preset', 'classic')
  await expect(line).toHaveCSS('animation-name', 'none')
  await page.keyboard.press('s')
  await expect(canvas).toHaveAttribute('data-preset', 'signal-flow')
  await expect(line).toHaveCSS('animation-name', 'ax-signal-flow')
  await viewControls(page).getByRole('button', { name: 'Pause motion' }).click()
  await expect(line).toHaveCSS('animation-name', 'none')

  // A press elsewhere closes the menu; the look lasts only while the page is open.
  await viewControls(page).getByRole('button', { name: /^Visual style: Signal Flow/ }).click()
  await expect(menu).toBeVisible()
  await page.mouse.click(4, 4)
  await expect(menu).toHaveCount(0)
  await page.reload()
  await expect(canvas).toHaveAttribute('data-preset', 'classic', { timeout: 15_000 })
})

test('the lens, the finder and the guide open over the canvas', async ({ page }) => {
  await openBakery(page)
  const canvas = await boxOf(page.locator('.workspace-canvas'))
  const inside = async (panel: Locator) => {
    await expect(panel).toBeVisible()
    expect(await panel.evaluate((element) => getComputedStyle(element).position)).toBe('absolute')
    const box = await boxOf(panel)
    expect(box.x).toBeGreaterThanOrEqual(canvas.x)
    expect(box.y).toBeGreaterThanOrEqual(canvas.y)
    expect(box.x + box.width).toBeLessThanOrEqual(canvas.x + canvas.width + 1)
    expect(box.y + box.height).toBeLessThanOrEqual(canvas.y + canvas.height + 1)
  }

  await viewControls(page).getByRole('button', { name: 'Open semantic lens' }).click()
  await inside(page.getByRole('dialog', { name: 'Compare process kinds' }))
  await page.keyboard.press('Escape')
  await page.keyboard.press('/')
  await inside(page.getByRole('dialog', { name: 'Find a process' }))
  await page.keyboard.press('Escape')
  await page.keyboard.press('?')
  const guide = page.getByRole('dialog', { name: 'Explore this workflow' })
  await inside(guide)
  // The guide's last action is the stage.
  await guide.getByRole('button', { name: 'Enter Presentation Stage' }).click()
  await expect(guide).toHaveCount(0)
  await expect.poll(() => searchOf(page)).toBe('?present=1')
})
