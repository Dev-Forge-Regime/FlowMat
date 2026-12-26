import { expect, test, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * What is typed into the inspector and not saved waits for its process or connection, against a mocked API: single fields
 * are saved when they are left, whole forms come back saying they are not saved, and leaving the flow is asked about.
 */
const workflow = (workflowId: string, workflowName: string) => ({ workflowId, projectId: 'prj-e2e', workflowName, workflowDesc: null,
  workflowType: 'standard', workflowStatus: 'draft' })
const node = (processId: string, processName: string, posX: number) => ({ processId, projectId: 'prj-e2e', workflowId: 'wf-forms',
  processName, processType: 'generic', nodeType: 'process', processStatus: 'ready', colorScheme: 'slate', posX, posY: 160,
  width: 150, height: 72, processDesc: null as string | null, version: 1, versionNonce: 1 })
const port = (processIoId: string, processId: string, direction: string, ioName: string) => ({ processIoId, processId, itemId: null,
  ioName, direction, ioType: 'data', quantity: null, unit: null, formula: null, colorScheme: 'sky', requiredYn: 'N',
  allowShortageYn: 'N', role: null, resourceType: 'data', schemaJson: null, validationRule: null })

interface Write { method: string; path: string; body: Record<string, unknown> }

async function openFlow(page: Page, options: { hold?: (write: Write) => Promise<void> | undefined; refuse?: () => boolean } = {}) {
  const processes = [node('mix', 'Mix', 60), node('fill', 'Fill', 420)]
  const processIos = [port('mix-out', 'mix', 'output', 'Mixture'), port('fill-in', 'fill', 'input', 'Mixture')]
  const connection = { connectionId: 'pipe', workflowId: 'wf-forms', fromProcessId: 'mix', toProcessId: 'fill', fromIoId: 'mix-out',
    toIoId: 'fill-in', sourceHandle: 'mix-out', targetHandle: 'fill-in', connectionType: 'flow', connectionLabel: 'Pipe',
    flowRate: null, unit: null, delayTimeSec: null, lossRate: null, priority: 0 }
  const policy = { processId: 'mix', timeoutSeconds: null, retryLimit: null, retryDelaySeconds: null, retryBackoff: null,
    maxRetryDelaySeconds: null, concurrencyLimit: null, version: 0 }
  const writes: Write[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') {
      const write = { method: request.method(), path: pathname, body: request.postData() ? request.postDataJSON() : {} }
      writes.push(write)
      await options.hold?.(write)
      if (options.refuse?.()) return route.fulfill({ status: 409, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: 'Locked by a review.' }) })
      const process = processes.find((one) => pathname === `/api/processes/${one.processId}`)
      if (process) return ok(route, Object.assign(process, write.body, { version: process.version + 1 }))
      const io = processIos.find((one) => pathname === `/api/process-ios/${one.processIoId}`)
      if (io) return ok(route, Object.assign(io, write.body))
      if (pathname === '/api/process-connections/pipe') return ok(route, Object.assign(connection, write.body))
      return ok(route, null)
    }
    if (pathname === '/api/workflows/wf-forms/canvas') {
      return ok(route, { workflow: workflow('wf-forms', 'Line'), graphSeq: 0, processes, processIos, connections: [connection],
        annotations: [], currentUserRole: 'owner' })
    }
    if (pathname.endsWith('/editor-document')) {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname.endsWith('/execution-policy')) return ok(route, { ...policy, processId: pathname.split('/')[3] })
    if (pathname === '/api/workflows') return ok(route, [workflow('wf-forms', 'Line')])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-forms')
  await expect(page.locator('.react-flow__node')).toHaveCount(2, { timeout: 15_000 })
  return { writes }
}

const pick = async (page: Page, id: string) => {
  const close = page.getByRole('button', { name: 'Close semantic passport' })
  if (await close.isVisible()) await close.click()
  await page.locator(`.react-flow__node[data-id="${id}"]`).click({ position: { x: 24, y: 18 } })
  await expect(page.locator('.inspector__title')).toHaveText({ mix: 'Mix', fill: 'Fill' }[id]!)
}
const field = (page: Page, label: string) => page.locator('.inspector label')
  .filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) })
const notice = (page: Page) => page.locator('.ws-unsaved')

test('the description, color and type of a process are saved when they are left', async ({ page }) => {
  const { writes } = await openFlow(page)
  await pick(page, 'mix')
  const description = field(page, 'Description').locator('textarea')
  await description.fill('Stirs for an hour')
  for (const [label, value] of [['Color', 'amber'], ['Node Type', 'equipment']]) {
    const choice = field(page, label).locator('select').first()
    await choice.focus()
    await choice.selectOption(value)
  }
  await pick(page, 'fill')
  await expect.poll(() => writes.map((write) => [write.path, write.body])).toEqual([
    ['/api/processes/mix', { processDesc: 'Stirs for an hour' }],
    ['/api/processes/mix', { colorScheme: 'amber' }],
    ['/api/processes/mix', { nodeType: 'equipment', processType: 'equipment' }],
  ])
  await pick(page, 'mix')
  await expect(description).toHaveValue('Stirs for an hour')
  await expect(notice(page)).toHaveCount(0)

  // An emptied description is emptied, not left as it was.
  await description.fill('')
  await description.press('Tab')
  await expect.poll(() => writes.at(-1)?.body).toEqual({ processDesc: '' })
})

test('a description that could not be saved comes back with the reason', async ({ page }) => {
  let refuse = true
  const { writes } = await openFlow(page, { refuse: () => refuse })
  await pick(page, 'mix')
  await field(page, 'Description').locator('textarea').fill('Stirs')
  await pick(page, 'fill')
  await expect.poll(() => writes.length).toBe(1)
  await pick(page, 'mix')
  await expect(field(page, 'Description').locator('textarea')).toHaveValue('Stirs')
  await expect(page.locator('.inspector').getByRole('alert')).toHaveText('Not saved: Locked by a review.')
  refuse = false
  await page.getByRole('button', { name: 'Save Node', exact: true }).click()
  await expect(page.locator('.inspector').getByRole('alert')).toHaveCount(0)
  await expect(notice(page)).toHaveCount(0)
})

test('a port, a connection and a policy half typed come back with their process or connection', async ({ page }) => {
  const { writes } = await openFlow(page)
  // A saved port changed, and a new one begun.
  await pick(page, 'mix')
  await field(page, 'Port Name').locator('input').fill('Blend')
  await page.getByRole('button', { name: 'Add Input', exact: true }).click()
  await expect(page.locator('.inspector__port-row')).toContainText('not saved yet')
  await field(page, 'Port Name').locator('input').fill('Water')
  const policy = page.getByRole('region', { name: 'Execution policy', exact: true })
  await policy.getByRole('button', { name: 'Edit policy' }).click()
  await policy.getByLabel('Time limit (s)').fill('600')

  await page.locator('.react-flow__edge[data-id="pipe"] .react-flow__edge-interaction').dispatchEvent('click', { bubbles: true })
  await expect(page.locator('.inspector__title')).toHaveText('Pipe')
  await field(page, 'Label').locator('input').fill('Hose')

  await pick(page, 'mix')
  await expect(field(page, 'Port Name').locator('input')).toHaveValue('Water')
  await expect(notice(page)).toHaveCount(2)
  await expect(policy.getByLabel('Time limit (s)')).toHaveValue('600')
  await page.locator('.inspector__port-row').click()
  await expect(field(page, 'Port Name').locator('input')).toHaveValue('Blend')
  await page.getByRole('button', { name: 'Save Port', exact: true }).click()
  await expect(page.locator('.inspector__port-row')).toContainText('Blend')
  await expect(notice(page)).toHaveCount(1)
  await notice(page).getByRole('button', { name: 'Discard' }).click()
  await expect(policy.getByRole('button', { name: 'Edit policy' })).toBeVisible()

  await page.locator('.react-flow__edge[data-id="pipe"] .react-flow__edge-interaction').dispatchEvent('click', { bubbles: true })
  await expect(field(page, 'Label').locator('input')).toHaveValue('Hose')
  await expect(notice(page)).toBeVisible()
  await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
  await expect(page.locator('.inspector__title')).toHaveText('Hose')
  await expect(notice(page)).toHaveCount(0)
  expect(writes.map((write) => write.path)).toEqual(['/api/process-ios/mix-out', '/api/process-connections/pipe'])
})

test('leaving the flow or the page with something typed is asked about, and not when all of it is saved', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await openFlow(page, { hold: (write) => ('processName' in write.body ? held : undefined) })
  await pick(page, 'mix')
  await page.getByRole('button', { name: 'Add Input', exact: true }).click()
  await field(page, 'Port Name').locator('input').fill('Water')

  const question = page.getByRole('dialog', { name: 'There is something you have not saved. Leave the flow?' })
  const home = page.locator('.workspace-topbar').getByRole('link', { name: /Home/ })
  await home.click()
  await question.getByRole('button', { name: 'Go back' }).click()
  await expect(field(page, 'Port Name').locator('input')).toHaveValue('Water')
  await expect(page).toHaveURL(/wf-forms/)

  const asked = page.waitForEvent('dialog')
  const reloading = page.evaluate(() => { window.location.reload() }).catch(() => undefined)
  const dialog = await asked
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await reloading
  await expect(field(page, 'Port Name').locator('input')).toHaveValue('Water')

  // Given up, only a name on its way is left, which leaving waits for without a question.
  await field(page, 'Port Name').locator('input').fill('')
  await field(page, 'Name').locator('input').fill('Blend')
  await home.click()
  await expect(page).toHaveURL(/wf-forms/)
  release()
  await expect(page).not.toHaveURL(/wf-forms/)
  await expect(question).toHaveCount(0)
})

test('logging out with something typed is asked about before anything is sent', async ({ page }) => {
  const { writes } = await openFlow(page)
  await pick(page, 'mix')
  await page.getByRole('button', { name: 'Add Input', exact: true }).click()
  await field(page, 'Port Name').locator('input').fill('Water')
  const loggedOut: string[] = []
  page.on('request', (request) => { if (request.url().endsWith('/api/auth/logout')) loggedOut.push(request.url()) })

  const logout = async () => {
    const account = page.locator('.shell-account__toggle')
    if (!await account.isVisible()) await page.getByRole('button', { name: 'Open menu' }).click()
    if (await account.getAttribute('aria-expanded') !== 'true') await account.click()
    await page.getByRole('button', { name: 'Logout', exact: true }).click()
  }
  await logout()
  const question = page.getByRole('dialog', { name: 'There is something you have not saved. Leave the flow?' })
  await question.getByRole('button', { name: 'Go back' }).click()
  await expect(question).toHaveCount(0)
  expect(loggedOut).toEqual([])
  await expect(field(page, 'Port Name').locator('input')).toHaveValue('Water')

  // Agreed to once, it is not asked again on the way out.
  await logout()
  await question.getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page).not.toHaveURL(/wf-forms/)
  await expect(question).toHaveCount(0)
  expect(loggedOut).toHaveLength(1)
  expect(writes.filter((write) => !write.path.startsWith('/api/auth'))).toEqual([])
})

test('what a process no longer shows once it is a gateway does not hold anyone back', async ({ page }) => {
  await openFlow(page)
  await pick(page, 'mix')
  const requirements = page.getByRole('region', { name: 'Requirements', exact: true })
  await requirements.getByRole('button', { name: 'Edit requirements' }).click()
  await requirements.getByRole('button', { name: 'Add requirement' }).click()
  const kind = field(page, 'Node Type').locator('select')
  await kind.focus()
  await kind.selectOption('split')
  await kind.press('Tab')
  await expect(requirements).toHaveCount(0)
  await page.locator('.workspace-topbar').getByRole('link', { name: /Home/ }).click()
  await expect(page).not.toHaveURL(/wf-forms/)
})
