import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// A canvas note of more than one line keeps its lines when it is edited.

test('a two-line note opened and saved as it is stays two lines', async ({ page }) => {
  const workflow = { workflowId: 'wf-note', projectId: 'prj-e2e', workflowName: 'Noted', workflowDesc: null,
    workflowType: 'standard', workflowStatus: 'draft' }
  const note = { annotationId: 'ann-1', workflowId: 'wf-note', projectId: 'prj-e2e', annotationType: 'text', shapeKind: null,
    posX: 200, posY: 200, width: 220, height: 90, rotation: 0, points: [], textContent: 'First line\nSecond line', style: {},
    zIndex: '1', groupId: null, lockedYn: 'N', version: 1, versionNonce: 1 }
  const saved: { textContent?: string }[] = []

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() !== 'GET') {
      if (pathname.includes('ann-1')) saved.push(request.postDataJSON() as { textContent?: string })
      return ok(route, note)
    }
    if (pathname === '/api/workflows/wf-note/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [], processIos: [], connections: [], annotations: [note],
        currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-note/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/workflows/wf-note')

  const drawn = page.locator('.flowmat-workspace-editor-layer [data-element-id]').filter({ hasText: 'Second line' }).first()
  await expect(drawn).toBeVisible()
  await page.keyboard.press('v')
  await drawn.dblclick()
  const ask = page.getByRole('dialog', { name: 'Edit annotation text' })
  const box = ask.getByRole('textbox')
  await expect(box).toHaveValue('First line\nSecond line')
  await box.press('Control+Enter')
  await expect(ask).toHaveCount(0)
  await expect.poll(() => saved.length).toBe(1)
  expect(saved[0].textContent).toBe('First line\nSecond line')
})
