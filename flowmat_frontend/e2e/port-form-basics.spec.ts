import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * A new port starts with every field, because a port without an item is described by its resource type and schema. Once an
 * item is chosen, the port needs only direction, item, name, quantity, unit and whether it must be connected: the rest fold
 * under "More settings", which still opens on demand.
 */
test('choosing an item folds the less common port fields away', async ({ page }) => {
  const workflow = { workflowId: 'wf-ports', projectId: 'prj-e2e', workflowName: 'Melon milk', workflowDesc: null,
    workflowType: 'standard', workflowStatus: 'draft' }
  const mix = { processId: 'mix', projectId: 'prj-e2e', workflowId: 'wf-ports', processName: 'Mix', processType: 'process',
    nodeType: 'process', processStatus: 'ready', colorScheme: 'slate', posX: 120, posY: 160, width: 180, height: 80,
    processDesc: null, version: 1, versionNonce: 1 }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') throw new Error(`Unexpected write ${request.method()} ${pathname}`)
    if (pathname === '/api/workflows/wf-ports/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [mix], processIos: [], connections: [], annotations: [],
        currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-ports/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/items') {
      return ok(route, [{ itemId: 'milk', projectId: 'prj-e2e', itemCode: 'MILK', itemName: 'Raw milk', itemType: 'raw',
        unitId: 'unit_kg', itemStatus: 'active' }])
    }
    if (pathname === '/api/units') return ok(route, [{ unitId: 'unit_kg', unitCode: 'kg', unitName: 'Kilogram', activeYn: 'Y' }])
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })

  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-ports')
  await page.locator('.react-flow__node[data-id="mix"]').click({ position: { x: 24, y: 18 }, timeout: 15_000 })
  // The inspector's buttons are drawn as buttons (the base layer strips their chrome).
  await expect(page.getByRole('button', { name: 'Add Input' })).toHaveCSS('border-top-width', '1px')
  await page.getByRole('button', { name: 'Add Input' }).click()
  const rule = page.getByRole('textbox', { name: 'Validation rule' })
  await expect(rule).toBeVisible()
  // The browser says late that the fields opened by themselves; that is not the person opening them, so they still fold.
  const more = page.locator('.inspector__more')
  await more.dispatchEvent('toggle')

  const field = (label: string) => page.locator('label').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) })
  await field('Item').locator('select').selectOption('milk')
  await expect(field('Port Name').locator('input')).toHaveValue('Raw milk')
  await expect(field('Unit').locator('input')).toHaveValue('kg')
  await expect(field('Required').locator('select')).toBeVisible()
  await expect(rule).toBeHidden()
  await expect(page.getByRole('button', { name: 'Create Port' })).toHaveCSS('border-top-width', '1px')

  await page.getByText('More settings', { exact: true }).click()
  await expect(rule).toBeVisible()
  await expect(field('Allow Shortage').locator('select')).toBeVisible()

  // Opened by hand they stay open for the next port; folded by hand they stay folded until another port is shown.
  await page.getByRole('button', { name: 'Add Output' }).click()
  await field('Item').locator('select').selectOption('milk')
  await expect(rule).toBeVisible()
  await more.locator('summary').press('Enter')
  await expect(rule).toBeHidden()
  // Each direction's unfinished port waits for its button; given up, the form is a new port's again.
  const giveUp = async () => {
    await expect(page.getByText('There are changes here you have not saved.')).toBeVisible()
    await expect(field('Item').locator('select')).toHaveValue('milk')
    await page.locator('.ws-unsaved').getByRole('button', { name: 'Discard' }).click()
    await expect(field('Item').locator('select')).toHaveValue('')
  }
  await page.getByRole('button', { name: 'Add Input' }).click()
  await giveUp()
  await expect(rule).toBeVisible()
  await page.getByText('More settings', { exact: true }).click()
  await expect(rule).toBeHidden()
  await page.getByRole('button', { name: 'Add Output' }).click()
  await giveUp()
  await expect(rule).toBeVisible()
})

/**
 * Saving a port, or another person's edit, gives the canvas a new version of the process while the next port is already
 * being written. The form keeps what was typed: it used to go back to the first port, and saving then changed that one.
 */
test('what is being typed stays when the process is saved again meanwhile', async ({ page }) => {
  const workflow = { workflowId: 'wf-typing', projectId: 'prj-e2e', workflowName: 'Melon milk', workflowDesc: null,
    workflowType: 'standard', workflowStatus: 'draft' }
  const mix = { processId: 'mix', projectId: 'prj-e2e', workflowId: 'wf-typing', processName: 'Mix', processType: 'process',
    nodeType: 'process', processStatus: 'ready', colorScheme: 'slate', posX: 120, posY: 160, width: 180, height: 80,
    processDesc: null, version: 1, versionNonce: 1 }
  const port = (processIoId: string, input: Record<string, unknown>) => ({ processIoId, processId: 'mix', itemId: null, ioName: null,
    direction: 'input', ioType: 'data', quantity: null, unit: null, formula: null, colorScheme: 'sky', requiredYn: 'Y',
    allowShortageYn: 'N', role: null, resourceType: 'data', schemaJson: null, validationRule: null, ...input })
  const ports = [port('p1', { ioName: 'Orders' }), port('p2', { ioName: 'Prices' })]
  const described: unknown[] = []
  const written: Array<{ method: string; path: string; name: unknown }> = []
  let answerCreate = () => {}
  const held = new Promise<void>((resolve) => { answerCreate = resolve })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') {
      const body = request.postDataJSON() as Record<string, unknown>
      // The process's description, saved when it is left.
      if (request.method() === 'PUT' && pathname === '/api/processes/mix') {
        described.push(body.processDesc)
        return ok(route, Object.assign(mix, body, { version: mix.version + 1 }))
      }
      written.push({ method: request.method(), path: pathname, name: body.ioName })
      if (request.method() === 'POST' && pathname === '/api/process-ios') {
        if (written.length === 1) await held
        const made = port(`p${ports.length + 1}`, body)
        ports.push(made)
        return ok(route, made)
      }
      if (request.method() === 'PUT' && pathname === '/api/process-ios/p2') return ok(route, { ...ports[1], ...body })
      throw new Error(`Unexpected write ${request.method()} ${pathname}`)
    }
    if (pathname === '/api/workflows/wf-typing/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [mix], processIos: ports, connections: [], annotations: [],
        currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-typing/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })

  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-typing')
  await page.locator('.react-flow__node[data-id="mix"]').click({ position: { x: 24, y: 18 }, timeout: 15_000 })
  const field = (label: string) => page.locator('.inspector label').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) })
  const name = field('Port Name').locator('input')
  const create = page.getByRole('button', { name: 'Create Port', exact: true })
  async function describe(direction: 'Add Input' | 'Add Output', portName: string) {
    await page.getByRole('button', { name: direction, exact: true }).click()
    await field('I/O Type').locator('select').selectOption('data')
    await name.fill(portName)
    await field('Quantity').locator('input').fill('')
  }

  await describe('Add Input', 'Stock')
  await create.click()
  // The next port, and the process's description, while the first is still being saved.
  await describe('Add Output', 'Plan')
  await field('Description').locator('textarea').fill('Plans the week')
  answerCreate()
  await expect(page.locator('.inspector__port-row')).toHaveCount(3)
  await expect(create).toBeVisible()
  await expect(name).toHaveValue('Plan')
  await expect(field('Direction').locator('select')).toHaveValue('output')
  await expect(field('Description').locator('textarea')).toHaveValue('Plans the week')
  await create.click()
  await expect(page.locator('.inspector__port-row')).toHaveCount(4)
  expect(described).toEqual(['Plans the week'])
  // Nothing else being written, the form is empty for the next port of the same direction: what is typed next adds a port.
  await expect(page.getByRole('status').filter({ hasText: 'Made the port Plan.' })).toBeVisible()
  await expect(create).toBeVisible()
  await expect(name).toHaveValue('')
  await expect(field('Direction').locator('select')).toHaveValue('output')
  await page.getByRole('button', { name: 'Change it', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Edit port Plan' })).toBeVisible()
  await expect(name).toHaveValue('Plan')

  // A port chosen from the list is still the one shown after it is saved.
  await page.locator('.inspector__port-row').filter({ hasText: 'Prices' }).click()
  await name.fill('Price list')
  await page.getByRole('button', { name: 'Save Port', exact: true }).click()
  await expect(page.locator('.inspector__port-row--selected')).toContainText('Price list')
  await expect(name).toHaveValue('Price list')
  expect(written).toEqual([
    { method: 'POST', path: '/api/process-ios', name: 'Stock' },
    { method: 'POST', path: '/api/process-ios', name: 'Plan' },
    { method: 'PUT', path: '/api/process-ios/p2', name: 'Price list' },
  ])
})
