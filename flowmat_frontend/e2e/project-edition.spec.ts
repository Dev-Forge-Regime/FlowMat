import { expect, test } from '@playwright/test'
import { home } from './support/home'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Editions (ADR-059): an ERP project's home has the ERP menus and no process-flow ones or workflow list, and a new project made
// for ERP gets its edition saved and opens the partners screen instead of the flow editor.
test('project edition: an ERP project starts without process flows', async ({ page }) => {
  const editions: Record<string, unknown>[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const project = (projectId: string, projectName: string) => ({ projectId, projectName, projectStatus: 'active', ownerId: 'demo-owner',
    visibility: 'private', projectDesc: null })
  const projects = [project('prj-erp', 'Bakery shop')]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    const method = request.method()
    if (method === 'GET' && pathname === '/api/projects/prj-erp/edition') {
      return ok(route, { projectId: 'prj-erp', erp: true, mes: false, flow: false, version: 1, updatedBy: 'demo-owner', updatedAt: null })
    }
    if (method === 'PUT' && pathname === '/api/projects/prj-new/edition') {
      editions.push(request.postDataJSON() as Record<string, unknown>)
      return ok(route, { projectId: 'prj-new', erp: true, mes: false, flow: false, version: 1, updatedBy: 'demo-owner', updatedAt: null })
    }
    if (await answerAuth(route, pathname)) return
    if (method === 'GET' && pathname === '/api/projects') return ok(route, projects)
    if (method === 'POST' && pathname === '/api/projects') {
      const created = project('prj-new', 'Second shop')
      projects.unshift(created)
      return ok(route, created)
    }
    if (method === 'GET' && ['/api/organizations', '/api/notifications', '/api/partners'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  const start = page.getByRole('region', { name: home.erpStart })
  await expect(start).toBeVisible({ timeout: 15_000 })
  await expect(start.getByRole('link', { name: 'Partners' })).toBeVisible()
  for (const name of ['Sales', 'Invoices', 'Receivables', 'Payables', 'Inventory', 'Settings']) {
    await expect(page.getByRole('link', { name, exact: true }).first()).toBeVisible()
  }
  for (const name of ['Runs', 'Templates', 'Rules']) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole('heading', { name: home.workflows })).toHaveCount(0)

  await page.getByPlaceholder(home.projectName).fill('Second shop')
  await page.getByRole('combobox', { name: home.usage }).selectOption('erp')
  await expect(page.getByText(home.erpHint)).toBeVisible()
  await page.getByRole('button', { name: home.create }).first().click()
  await expect(page).toHaveURL(/\/projects\/prj-new\/partners$/)
  expect(editions).toEqual([{ erp: true, mes: false, flow: false, expectedVersion: 0 }])
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
