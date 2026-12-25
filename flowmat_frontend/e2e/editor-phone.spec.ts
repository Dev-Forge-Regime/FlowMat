import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// On a phone the canvas keeps the screen's width; the side panels follow below it. Mocked API only.

const workflow = { workflowId: 'wf-phone', projectId: 'prj-e2e', workflowName: 'Line', workflowDesc: null,
  workflowType: 'standard', workflowStatus: 'draft' }

test('the flow editor shows its canvas on a 390 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.addInitScript(() => localStorage.setItem('flowmat.language', 'ko'))
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/workflows/wf-phone/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [], processIos: [], connections: [], annotations: [], currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-phone/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.evaluate(() => {
    history.pushState({}, '', '/projects/prj-e2e/workflows/wf-phone')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  const canvas = page.locator('.workspace-canvas')
  await expect(canvas).toBeVisible({ timeout: 15_000 })
  const box = (await canvas.boundingBox())!
  expect(box.width).toBeGreaterThan(330)
  expect(box.height).toBeGreaterThan(300)

  // Every name in the ribbon and the bar of views stays on one line; what does not fit is reached by swiping.
  for (const label of await page.locator('.ribbon-button__label, .diagram-nav-mode').all()) {
    const lines = await label.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
    })
    expect(lines, await label.textContent() ?? '').toBeLessThanOrEqual(1)
  }
  const bar = (await page.locator('.diagram-nav').boundingBox())!
  expect(bar.x).toBeGreaterThanOrEqual(0)
  expect(bar.x + bar.width).toBeLessThanOrEqual(390)
  expect(bar.y + bar.height).toBeLessThanOrEqual(box.y + box.height)
})
