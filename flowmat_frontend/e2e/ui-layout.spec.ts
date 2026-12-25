import { expect, test, type Page } from '@playwright/test'
import { home } from './support/home'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// Screen layout: the home page follows the theme, the overview chart with no value has no piled-up ticks, and the workspace's check
// row and header keep their parts apart (S-2). Mocked API only; each is checked in the light and the dark theme.

const workflow = { workflowId: 'wf-lay', projectId: 'prj-e2e', workflowName: 'Layout line', workflowDesc: null,
  workflowType: 'standard', workflowStatus: 'draft' }

async function mockWorkspace(page: Page) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/workflows/wf-lay/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [], processIos: [], connections: [], annotations: [], currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-lay/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
}

/** Relative luminance (0 dark .. 1 light) of a computed rgb()/color() background. */
function luminance(color: string): number {
  const [r, g, b] = (color.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number)
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the home page follows the ${colorScheme} theme instead of staying dark`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme })
    const page = await context.newPage()
    await mockWorkspace(page)
    await mockedLogin(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(home.greetingStart)
    const background = await page.locator('.home-page').first().evaluate((element) => getComputedStyle(element).backgroundColor)
    if (colorScheme === 'light') expect(luminance(background)).toBeGreaterThan(0.8)
    else expect(luminance(background)).toBeLessThan(0.2)
    await context.close()
  })

  test(`the overview chart with no value draws one 0 tick, not piled-up labels (${colorScheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme, locale: 'en-US' })
    const page = await context.newPage()
    const projectId = 'prj-zero'
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const { pathname } = new URL(route.request().url())
      if (pathname === `/api/projects/${projectId}/edition`) {
        return ok(route, { projectId, erp: true, mes: false, flow: false, version: 1, updatedBy: 'demo-owner', updatedAt: null })
      }
      if (await answerAuth(route, pathname)) return
      if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
      return ok(route, [])
    })
    await mockedLogin(page)
    await page.goto(`/projects/${projectId}/overview`)
    const chart = page.getByRole('img', { name: 'Sales and purchases by month' })
    await expect(chart).toBeVisible()
    const ticks = await chart.locator('text[text-anchor="end"]').allTextContents()
    expect(ticks).toEqual(['0'])
    await context.close()
  })

  test(`the workspace's check row and header keep their parts apart (${colorScheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme, viewport: { width: 1280, height: 800 } })
    const page = await context.newPage()
    await mockWorkspace(page)
    await mockedLogin(page)
    await page.goto('/projects/prj-e2e/workflows/wf-lay')
    const checks = page.getByRole('region', { name: 'Workflow validation' })
    await expect(checks.getByText('Not published yet')).toBeVisible()
    // The note after Publish revision ends before the next control begins.
    const note = await checks.getByText('Not published yet').boundingBox()
    const next = await checks.getByRole('button', { name: 'Try it' }).boundingBox()
    expect(note && next && note.x + note.width + 4 <= next.x + 0.5).toBeTruthy()
    // The tool hint stops before the theme switcher, which floats over the top right corner.
    const hint = await page.getByText(/^Current tool:/).boundingBox()
    const switcher = await page.locator('.theme-switcher').boundingBox()
    expect(hint && switcher && hint.x + hint.width <= switcher.x).toBeTruthy()
    // The Home link is told apart from the ribbon's Home tab, and keeps its name.
    await expect(page.getByRole('link', { name: 'Home' })).toHaveText('← Home')
    // On a narrow screen the hint is left out instead of covering the name.
    await page.setViewportSize({ width: 480, height: 800 })
    await expect(page.getByText(/^Current tool:/)).toBeHidden()
    await context.close()
  })
}
