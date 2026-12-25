import { expect, test, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * What someone puts into the flow editor is not lost without a word, against a mocked API: a port typed after another does
 * not change the first one, a name is saved when it is left and kept when it cannot be, deleting what undo does not bring
 * back is asked about, and a refused connection says why.
 */
const workflow = { workflowId: 'wf-keep', projectId: 'prj-e2e', workflowName: 'Line', workflowDesc: null, workflowType: 'standard',
  workflowStatus: 'draft' }
const node = (processId: string, processName: string, posX: number) => ({ processId, projectId: 'prj-e2e', workflowId: 'wf-keep',
  processName, processType: 'process', nodeType: 'process', processStatus: 'ready', colorScheme: 'slate', posX, posY: 160,
  width: 150, height: 72, processDesc: null, version: 1, versionNonce: 1 })
const item = (itemId: string, itemName: string) => ({ itemId, projectId: 'prj-e2e', itemCode: itemId.toUpperCase(), itemName,
  itemType: 'raw', unitId: 'unit_kg', itemStatus: 'active' })

interface Write { method: string; path: string; body: Record<string, unknown> | null }

async function openLine(page: Page, options: { refuse?: (write: Write) => string | null; language?: 'ko' } = {}) {
  const processes = [node('mix', 'Mix', 60), node('fill', 'Fill', 400)]
  const ports: Array<Record<string, unknown>> = []
  const writes: Write[] = []
  if (options.language) await page.addInitScript((language) => localStorage.setItem('flowmat.language', language), options.language)
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') {
      const write: Write = { method: request.method(), path: pathname, body: request.postData() ? request.postDataJSON() : null }
      writes.push(write)
      const reason = options.refuse?.(write)
      if (reason) return route.fulfill({ status: 409, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: reason }) })
      const id = pathname.split('/').pop()
      if (request.method() === 'POST' && pathname === '/api/process-ios') {
        const made = { formula: null, ...write.body, processIoId: `io-${ports.length + 1}` }
        ports.push(made)
        return ok(route, made)
      }
      if (request.method() === 'PUT' && pathname.startsWith('/api/processes/')) {
        const changed = processes.find((one) => one.processId === id)!
        return ok(route, Object.assign(changed, write.body, { version: changed.version + 1 }))
      }
      if (request.method() === 'DELETE' && pathname.startsWith('/api/process-ios/')) {
        ports.splice(ports.findIndex((one) => one.processIoId === id), 1)
      }
      return ok(route, null)
    }
    if (pathname === '/api/workflows/wf-keep/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes, processIos: ports, connections: [], annotations: [], currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-keep/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/items') return ok(route, [item('milk', 'Raw milk'), item('sugar', 'Sugar')])
    if (pathname === '/api/units') return ok(route, [{ unitId: 'unit_kg', unitCode: 'kg', unitName: 'Kilogram', activeYn: 'Y' }])
    // A refused publish opens the check, which reads this.
    if (pathname === '/api/workflows/wf-keep/validation') {
      return ok(route, { errors: 2, warnings: 0, issues: processes.map(({ processId }) => ({
        severity: 'error', code: 'REQUIRED_INPUT_UNCONNECTED', processId, ioId: null, connectionId: null,
        message: 'Required input port has no connection.' })) })
    }
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-keep')
  await expect(page.locator('.react-flow__node')).toHaveCount(2, { timeout: 15_000 })
  return { ports, writes }
}

const process = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const field = (page: Page, label: string) => page.locator('.inspector label')
  .filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) })

test('a port typed right after another is a second port, and deleting one is asked about', async ({ page }) => {
  const { ports, writes } = await openLine(page)
  await process(page, 'mix').click({ position: { x: 24, y: 18 } })
  await page.getByRole('button', { name: 'Add Input' }).click()
  await expect(field(page, 'Item').locator('select')).toBeFocused()
  for (const [itemId, quantity] of [['milk', '100'], ['sugar', '5']]) {
    await field(page, 'Item').locator('select').selectOption(itemId)
    await field(page, 'Quantity').locator('input').fill(quantity)
    await page.locator('.inspector form').filter({ has: page.locator('span', { hasText: /^Direction$/ }) }).locator('button[type="submit"]').click()
    await expect(page.locator('.inspector__port-row')).toHaveCount(itemId === 'milk' ? 1 : 2)
  }
  expect(ports.map((port) => [port.itemId, port.ioName, Number(port.quantity)])).toEqual([['milk', 'Raw milk', 100], ['sugar', 'Sugar', 5]])
  expect(writes.filter((write) => write.method === 'PUT')).toEqual([])

  await page.locator('.inspector__port-row').filter({ hasText: 'Raw milk' }).click()
  await page.getByRole('button', { name: 'Delete Port' }).click()
  const question = page.getByRole('dialog', { name: 'Delete the port Raw milk? It cannot be undone.' })
  await question.getByRole('button', { name: 'Go back' }).click()
  await expect(page.locator('.inspector__port-row')).toHaveCount(2)

  // The process goes with its ports, which undo does not bring back.
  await page.getByRole('button', { name: 'Delete Node', exact: true }).click()
  await expect(page.getByRole('dialog', { name: /also deletes its 2 ports, and cannot be undone/ })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(writes.filter((write) => write.method === 'DELETE')).toEqual([])
})

test('a name is saved when it is left, and kept with the reason when it cannot be saved', async ({ page }) => {
  let refuse = false
  const { writes } = await openLine(page, { refuse: (write) => (refuse && write.method === 'PUT' ? 'The name is taken.' : null) })
  const name = page.getByLabel('Name', { exact: true })
  await process(page, 'mix').click({ position: { x: 24, y: 18 } })
  await name.fill('Blend')
  await process(page, 'fill').click({ position: { x: 24, y: 18 } })
  await expect(process(page, 'mix')).toContainText('Blend')
  await expect(name).toHaveValue('Fill')
  expect(writes.map((write) => [write.path, write.body?.processName])).toEqual([['/api/processes/mix', 'Blend']])

  refuse = true
  await name.fill('Blend')
  await name.press('Tab')
  await expect(page.getByRole('alert').filter({ hasText: 'The name is not saved: The name is taken.' })).toBeVisible()
  await expect(name).toHaveValue('Blend')
  // It is still there after looking at another process.
  await process(page, 'mix').click({ position: { x: 24, y: 18 } })
  await expect(page.getByRole('alert').filter({ hasText: 'The name is not saved' })).toHaveCount(0)
  await process(page, 'fill').click({ position: { x: 24, y: 18 } })
  await expect(name).toHaveValue('Blend')
  await expect(page.getByRole('alert').filter({ hasText: 'The name is not saved: The name is taken.' })).toBeVisible()
  refuse = false
  await name.focus()
  await name.press('Tab')
  await expect(process(page, 'fill')).toContainText('Blend')
  await expect(page.getByRole('alert').filter({ hasText: 'The name is not saved' })).toHaveCount(0)
})

test('a refused connection and a refused publish say what to do, in Korean by the names on the canvas', async ({ page }) => {
  await openLine(page, { language: 'ko', refuse: (write) => (write.path === '/api/process-connections'
    ? 'Connected ports itemId must match.'
    : write.path.endsWith('/revisions') ? 'Workflow has 2 error(s): PORT_X: Port 3e691ab5 has no connection.; PORT_X: Port e51b has no connection.' : null) })
  const out = await process(page, 'mix').locator('.react-flow__handle.source').boundingBox()
  const into = await process(page, 'fill').locator('.react-flow__handle.target').boundingBox()
  await page.mouse.move(out!.x + out!.width / 2, out!.y + out!.height / 2)
  await page.mouse.down()
  await page.mouse.move(into!.x + into!.width / 2, into!.y + into!.height / 2, { steps: 12 })
  await page.mouse.up()
  await expect(page.locator('.ws-alert')).toHaveText('두 포트의 품목이 서로 다릅니다. 같은 품목의 포트끼리 이으세요.')

  const check = page.getByRole('region', { name: '공정도 검사' })
  await check.getByRole('button', { name: '발행', exact: true }).click()
  await expect(check.getByRole('alert')).toHaveText('오류 2개를 고쳐야 발행할 수 있습니다. 아래 목록에서 고치세요.')
  // The list it points to, from the check.
  await expect(check.getByRole('button', { name: /필수 입력에 연결이 없음/ })).toHaveCount(2)
})
