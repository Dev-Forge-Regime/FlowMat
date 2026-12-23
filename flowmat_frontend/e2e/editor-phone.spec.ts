import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// On a phone the canvas keeps the screen's width; the side panels follow below it. Mocked API only.

const workflow = { workflowId: 'wf-phone', projectId: 'prj-e2e', workflowName: 'Line', workflowDesc: null,
  workflowType: 'standard', workflowStatus: 'draft' }

test('the flow editor shows its canvas on a 390 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/workflows/wf-phone/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [], processIos: [], connections: [], annotations: [], currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-phone/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, z: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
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
})
