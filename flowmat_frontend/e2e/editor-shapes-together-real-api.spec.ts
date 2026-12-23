import { expect, test, type Browser, type Page } from '@playwright/test'

test.skip(!process.env.REAL_API_E2E, 'Needs the real backend and demo seed')

/**
 * Two people drawing at once (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md): two browsers open the same
 * workflow and each moves a different shape. The second browser never hears about the first one's save (its live
 * connection is cut), so it saves from an out-of-date document, which a whole-document save would refuse. As element
 * changes, both moves are kept. Moving the shape the first browser moved, from that out-of-date document, is refused and
 * named.
 */
test('two browsers moving different shapes both keep their moves', async ({ browser }) => {
  test.setTimeout(90_000)
  const first = await signIn(browser)
  const second = await signIn(browser, { deaf: true })
  const call = async (method: 'get' | 'post' | 'put' | 'delete', path: string, data?: Record<string, unknown>) => {
    const response = await first.page.request[method](`/api${path}`, { headers: first.headers, data })
    expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBe(true)
    return (await response.json()).data
  }
  const workflow = await call('post', '/workflows', { projectId: 'prj_demo_main', workflowName: `Shapes together ${Date.now()}` })
  const workflowId = workflow.workflowId as string
  try {
    const rectangle = (id: string, x: number, order: number) => ({ id, type: 'rectangle', x, y: 80, width: 120, height: 80, order,
      geometry: { cornerRadius: 0 }, style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, strokeStyle: 'solid', opacity: 1 } })
    await call('put', `/workflows/${workflowId}/editor-document`, { expectedVersion: 0, nextElementSeq: 3,
      camera: { x: 0, y: 0, zoom: 1 },
      elements: [rectangle('shape-1', 80, 1), rectangle('shape-2', 400, 2)] })

    for (const one of [first, second]) await open(one.page, workflowId)
    await move(first.page, 'shape-1', 0, 120)
    await expect.poll(async () => y(await call('get', `/workflows/${workflowId}/editor-document`), 'shape-1')).toBeGreaterThan(150)
    // The second browser still shows shape-1 where it was, and moves shape-2.
    await move(second.page, 'shape-2', 0, 120)
    await expect.poll(async () => y(await call('get', `/workflows/${workflowId}/editor-document`), 'shape-2')).toBeGreaterThan(150)
    const both = await call('get', `/workflows/${workflowId}/editor-document`)
    expect(y(both, 'shape-1')).toBeGreaterThan(150)
    expect(y(both, 'shape-2')).toBeGreaterThan(150)

    // The second browser now moves shape-1 too, from before the first browser's move: refused, and it says which.
    await second.page.reload()
    await open(second.page, workflowId, false)
    const stale = await call('get', `/workflows/${workflowId}/editor-document`)
    await call('put', `/workflows/${workflowId}/editor-document`, { expectedVersion: stale.version,
      nextElementSeq: stale.nextElementSeq, camera: stale.camera, elements: stale.elements.map((element: Record<string, unknown>) =>
        element.id === 'shape-1' ? { ...element, x: 10 } : element) })
    await move(second.page, 'shape-1', 0, 40)
    await expect(second.page.getByText('shape-1 was changed by someone else. Their version is shown.')).toBeVisible()
  } finally {
    await first.page.request.delete(`/api/workflows/${workflowId}`, { headers: first.headers })
    await first.page.context().close()
    await second.page.context().close()
  }
})

/**
 * Two people adding shapes at once: each duplicates a different shape, and both copies are given the same id. The second
 * browser never hears about the first one's copy, so its save is refused; its copy is saved under another id, not lost.
 */
test('two browsers adding shapes at once both keep their new shapes', async ({ browser }) => {
  test.setTimeout(90_000)
  const first = await signIn(browser)
  const second = await signIn(browser, { deaf: true })
  const call = async (method: 'get' | 'post' | 'put' | 'delete', path: string, data?: Record<string, unknown>) => {
    const response = await first.page.request[method](`/api${path}`, { headers: first.headers, data })
    expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBe(true)
    return (await response.json()).data
  }
  const workflow = await call('post', '/workflows', { projectId: 'prj_demo_main', workflowName: `Shapes added ${Date.now()}` })
  const workflowId = workflow.workflowId as string
  const widths = async () => ((await call('get', `/workflows/${workflowId}/editor-document`)).elements as { width: number }[])
    .map((element) => element.width).sort((a, b) => a - b)
  try {
    const rectangle = (id: string, x: number, width: number, order: number) => ({ id, type: 'rectangle', x, y: 80, width,
      height: 80, order, geometry: { cornerRadius: 0 },
      style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, strokeStyle: 'solid', opacity: 1 } })
    await call('put', `/workflows/${workflowId}/editor-document`, { expectedVersion: 0, nextElementSeq: 3,
      camera: { x: 0, y: 0, zoom: 1 }, elements: [rectangle('shape-1', 80, 100, 1), rectangle('shape-2', 400, 140, 2)] })

    for (const one of [first, second]) await open(one.page, workflowId)
    const duplicate = async (page: Page, id: string) => {
      await page.locator(`[data-element-id="${id}"]`).click()
      await page.keyboard.press('Control+d')
    }
    await duplicate(first.page, 'shape-1')
    await expect.poll(widths).toEqual([100, 100, 140])
    await duplicate(second.page, 'shape-2')
    await expect.poll(widths).toEqual([100, 100, 140, 140])
    await expect(second.page.locator('[data-element-id]')).toHaveCount(4)
  } finally {
    await first.page.request.delete(`/api/workflows/${workflowId}`, { headers: first.headers })
    await first.page.context().close()
    await second.page.context().close()
  }
})

/** Undo on the canvas takes back one's own edit, not what someone else added after it (ADR-042). */
test('undo takes back my edit and leaves what the other person added since', async ({ browser }) => {
  test.setTimeout(90_000)
  const first = await signIn(browser)
  const second = await signIn(browser)
  const call = async (method: 'get' | 'post' | 'put' | 'delete', path: string, data?: Record<string, unknown>) => {
    const response = await first.page.request[method](`/api${path}`, { headers: first.headers, data })
    expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBe(true)
    return (await response.json()).data
  }
  const workflow = await call('post', '/workflows', { projectId: 'prj_demo_main', workflowName: `Undo together ${Date.now()}` })
  const workflowId = workflow.workflowId as string
  const stored = async () => ((await call('get', `/workflows/${workflowId}/editor-document`)).elements as
    { id: string; y: number; width: number }[])
  try {
    const rectangle = (id: string, x: number, width: number, order: number) => ({ id, type: 'rectangle', x, y: 80, width,
      height: 80, order, geometry: { cornerRadius: 0 },
      style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, strokeStyle: 'solid', opacity: 1 } })
    await call('put', `/workflows/${workflowId}/editor-document`, { expectedVersion: 0, nextElementSeq: 3,
      camera: { x: 0, y: 0, zoom: 1 }, elements: [rectangle('shape-1', 80, 100, 1), rectangle('shape-2', 400, 140, 2)] })

    for (const one of [first, second]) await open(one.page, workflowId)
    await move(first.page, 'shape-1', 0, 120)
    await expect.poll(async () => (await stored()).find((element) => element.id === 'shape-1')?.y).toBeGreaterThan(150)
    // The second person adds a copy of their own, which the first one's screen then shows.
    await second.page.locator('[data-element-id="shape-2"]').click()
    await second.page.keyboard.press('Control+d')
    await expect(first.page.locator('[data-element-id]')).toHaveCount(3)

    await first.page.keyboard.press('Control+z')
    await expect.poll(async () => (await stored()).find((element) => element.id === 'shape-1')?.y).toBe(80)
    expect((await stored()).map((element) => element.width).sort()).toEqual([100, 140, 140])

    await first.page.keyboard.press('Control+y')
    await expect.poll(async () => (await stored()).find((element) => element.id === 'shape-1')?.y).toBeGreaterThan(150)
    expect((await stored()).map((element) => element.width).sort()).toEqual([100, 140, 140])
  } finally {
    await first.page.request.delete(`/api/workflows/${workflowId}`, { headers: first.headers })
    await first.page.context().close()
    await second.page.context().close()
  }
})

/** A new browser signed in as the demo owner; a deaf one hears no live updates. */
async function signIn(browser: Browser, { deaf = false } = {}): Promise<{ page: Page; headers: Record<string, string> }> {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  if (deaf) {
    // Accept the live connection but never pass anything on, so this browser never refetches on someone else's save.
    await page.routeWebSocket(/\/ws/, () => {})
  }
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

async function open(page: Page, workflowId: string, navigate = true) {
  if (navigate) await page.goto(`/projects/prj_demo_main/workflows/${workflowId}`)
  await expect(page.locator('[data-element-id="shape-2"]')).toBeVisible()
  // The pointer, so a press on a shape moves it (the canvas opens with the process tool).
  await page.keyboard.press('v')
}

async function move(page: Page, id: string, dx: number, dy: number) {
  const box = await page.locator(`[data-element-id="${id}"]`).boundingBox()
  if (!box) throw new Error(`${id} is not on the page`)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= 5; step++) await page.mouse.move(x + (dx * step) / 5, y + (dy * step) / 5)
  await page.mouse.up()
}

function y(document: { elements: { id: string; y: number }[] }, id: string): number {
  const element = document.elements.find((one) => one.id === id)
  if (!element) throw new Error(`${id} is not in the document`)
  return element.y
}
