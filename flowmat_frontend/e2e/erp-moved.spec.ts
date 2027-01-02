import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'Asia/Seoul', locale: 'ko-KR' })

// A project whose ERP moved to its own service (ADR-124): every ERP screen says so.
test('a moved ERP is told about on its screens, with the way to the new one', async ({ page }) => {
  const projectId = 'prj-moved'
  let url: string | null = 'https://erp.example.test/'
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    // Before the sign-in answers, which give an edition with nothing moved.
    if (pathname.endsWith('/edition')) {
      return ok(route, { projectId, erp: true, mes: true, flow: true, version: 0, updatedBy: null, updatedAt: null,
        moves: [{ product: 'erp', movedAt: '2041-09-20T01:00:00Z', url }] })
    }
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    return ok(route, [])
  })
  await mockedLogin(page)
  const notice = page.getByRole('status').filter({ hasText: '새 ERP로 옮겼습니다' })

  await page.goto(`/projects/${projectId}/partners`)
  await expect(notice).toContainText('이 프로젝트의 ERP는 2041년 9월 20일에 새 ERP로 옮겼습니다.', { timeout: 15_000 })
  await expect(notice).toContainText('옛것입니다')
  await expect(notice.getByRole('link', { name: '새 ERP 열기' })).toHaveAttribute('href', 'https://erp.example.test/')
  await page.setViewportSize({ width: 390, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 800 })

  // Not on a screen of something that is still here, and no link when the server was not told where.
  await page.goto(`/projects/${projectId}/runs`)
  await expect(page.getByRole('heading').first()).toBeVisible()
  await expect(notice).toHaveCount(0)
  url = null
  await page.goto(`/projects/${projectId}/inventory`)
  await expect(notice).toBeVisible()
  await expect(notice.getByRole('link')).toHaveCount(0)
})
