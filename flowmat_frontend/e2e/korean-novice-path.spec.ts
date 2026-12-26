import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * A Korean browser sees the novice path in Korean: the first-run guide, the check row, the issue and its one-click fix.
 * English stays the default for an English browser, and the language buttons switch and remember the choice.
 */
test.use({ locale: 'ko-KR' })

test('a Korean browser checks and fixes the flow in Korean, and can switch to English', async ({ page }) => {
  const workflow = { workflowId: 'wf-ko', projectId: 'prj-e2e', workflowName: '메론우유', workflowDesc: null,
    workflowType: 'standard', workflowStatus: 'draft' }
  const mix = { processId: 'mix', projectId: 'prj-e2e', workflowId: 'wf-ko', processName: '혼합', processType: 'process',
    nodeType: 'process', processStatus: 'ready', colorScheme: 'slate', posX: 120, posY: 160, width: 180, height: 80,
    processDesc: null, version: 1, versionNonce: 1 }
  let milk = { processIoId: 'mix-milk', processId: 'mix', itemId: 'milk', ioName: '원유', direction: 'input', ioType: 'material',
    quantity: 100, unit: 'kg', formula: null, colorScheme: 'sky', requiredYn: 'Y', allowShortageYn: 'N', resourceType: 'material' }
  const out = { ...milk, processIoId: 'mix-out', itemId: null, ioName: '혼합액', direction: 'output', quantity: 112,
    colorScheme: 'emerald', requiredYn: 'N' }

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (request.method() === 'PUT' && pathname === '/api/process-ios/mix-milk') {
      milk = { ...milk, requiredYn: 'N' }
      return ok(route, milk)
    }
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, contentType: 'application/json',
        body: JSON.stringify({ success: false, data: null, message: `Unmocked ${request.method()} ${pathname}` }) })
    }
    if (pathname === '/api/workflows/wf-ko/canvas') {
      return ok(route, { workflow, graphSeq: 0, processes: [mix], processIos: [milk, out], connections: [], annotations: [],
        currentUserRole: 'owner' })
    }
    if (pathname === '/api/workflows/wf-ko/editor-document') {
      return ok(route, { schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 0, versionNonce: 0, elements: [] })
    }
    if (pathname === '/api/workflows/wf-ko/validation') {
      return ok(route, milk.requiredYn === 'Y'
        ? { errors: 1, warnings: 0, issues: [{ severity: 'error', code: 'REQUIRED_INPUT_UNCONNECTED', processId: 'mix',
          ioId: 'mix-milk', connectionId: null, message: 'Required input port mix-milk has no connection.', supportedFixes: [] }] }
        : { errors: 0, warnings: 0, issues: [] })
    }
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })

  await mockedLogin(page)
  // The home header and the notifications speak Korean.
  await expect(page.getByRole('button', { name: '로그아웃', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '조직', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '알림' })).toContainText('새 알림이 없습니다.')
  await page.goto('/projects/prj-e2e/workflows/wf-ko')
  await expect(page.locator('details[aria-label="여기서 시작"] summary')).toContainText('5단계 중', { timeout: 15_000 })
  // So does the view dock at the canvas's bottom right.
  const dock = page.getByRole('toolbar', { name: '보기 도구' })
  await expect(dock.getByRole('button', { name: '화살표 방향으로 경로 따라가기' })).toHaveText('경로')
  await expect(dock.getByRole('button', { name: '전체 지도 열기' })).toHaveText('지도')

  const check = page.getByRole('region', { name: '공정도 검사' })
  await expect(check.getByRole('button', { name: '발행' })).toBeVisible()
  await check.getByRole('button', { name: '검사', exact: true }).click()
  await expect(check).toContainText('오류 1개, 경고 0개')
  await expect(check.getByRole('button', { name: '오류: 필수 입력에 연결이 없음 — 혼합 / 원유' }))
    .toBeVisible()
  // The one-click fix is drawn as a button, not as text run on after the message.
  await expect(check.getByRole('button', { name: '재고에서 가져오기 (필수 아님)' })).toHaveCSS('border-top-width', '1px')
  await check.getByRole('button', { name: '재고에서 가져오기 (필수 아님)' }).click()
  await expect(check).toContainText('문제가 없습니다.')

  // The port form of the selected step speaks Korean too.
  await page.locator('.react-flow__node[data-id="mix"]').click({ position: { x: 24, y: 18 } })
  await expect(page.getByRole('button', { name: '입력 추가' })).toBeVisible()
  await expect(page.getByRole('heading', { name: "'원유' 고치기" })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '포트 이름' })).toHaveValue('원유')
  await expect(page.getByRole('button', { name: '포트 저장' })).toBeVisible()

  // The choice is kept: after English is chosen the page reloads in English and stays so.
  await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'EN' }).click()
  await expect(page.getByRole('region', { name: 'Workflow validation' }).getByRole('button', { name: 'Check workflow' }))
    .toBeVisible({ timeout: 15_000 })
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'EN' })).toHaveAttribute('aria-pressed', 'true')
})

test('a Korean browser enters items and stock in Korean, with a way back to the flow', async ({ page }) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (route.request().method() !== 'GET') throw new Error(`Unexpected write ${pathname}`)
    if (pathname === '/api/projects/prj-e2e') return ok(route, { projectId: 'prj-e2e', projectName: '우유 시험', ownerId: 'demo-owner' })
    // The stock tab adds up open work orders; an empty list is not that shape.
    if (pathname === '/api/material-requirements') return ok(route, { orders: 0, problems: [], lines: [] })
    if (pathname === '/api/units') return ok(route, [{ unitId: 'unit_kg', unitCode: 'kg', unitName: 'Kilogram', unitType: 'mass',
      baseUnitCode: null, conversionRate: 1, activeYn: 'Y' }])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/inventory?from=wf-ko')
  await expect(page.getByRole('link', { name: '공정도로 돌아가기' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('tab', { name: '품목 (0)' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: '품목 추가' })).toBeVisible()
  // A seeded unit and the codes the form stores are named in Korean; the values sent stay the codes.
  const itemForm = page.locator('section').filter({ has: page.getByRole('heading', { name: '품목 추가' }) })
  const field = (label: string) => itemForm.locator('label').filter({ has: page.getByText(label, { exact: true }) })
  await expect(field('단위 *').locator('option[value="unit_kg"]')).toHaveText('kg · 킬로그램 (무게)')
  await expect(field('종류').locator('input')).toHaveValue('일반')
  await expect(field('분류').locator('option[value="material"]')).toHaveText('자재')
  await expect(page.getByText('엑셀·CSV 가져오기', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '재고', exact: true }).click()
  await expect(page.getByRole('heading', { name: '재고 추가' })).toBeVisible()
  await expect(page.getByRole('link', { name: '공정도로 돌아가기' })).toHaveAttribute('href', '/projects/prj-e2e/workflows/wf-ko')
})

test('a Korean browser signs in in Korean, and at 1440 px the account mark clears the theme and language pill', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    return ok(route, [])
  })
  await page.goto('/')
  await expect(page.getByText('아이디 또는 이메일', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '로그인하기', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '회원가입', exact: true }).first().click()
  await expect(page.getByRole('button', { name: '코드 보내기', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '계정 만들기', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '로그인', exact: true }).first().click()

  await mockedLogin(page)
  const pill = await page.locator('.theme-switcher').boundingBox()
  for (const target of [page.locator('header').getByText('DE', { exact: true }), page.getByRole('button', { name: '로그아웃', exact: true })]) {
    const box = await target.boundingBox()
    expect(pill && box, 'the pill and the header control are on the page').toBeTruthy()
    const apart = box!.x + box!.width <= pill!.x || pill!.x + pill!.width <= box!.x
      || box!.y + box!.height <= pill!.y || pill!.y + pill!.height <= box!.y
    expect(apart, 'the header control does not sit under the theme and language pill').toBe(true)
  }
})

/** The production screen speaks Korean too: its tabs, the start form, the flow execution and work order tabs. */
test('a Korean browser sees the production screen in Korean', async ({ page }) => {
  const workflow = { workflowId: 'wf-ko', projectId: 'prj-e2e', workflowName: '메론우유', workflowDesc: null,
    workflowType: 'standard', workflowStatus: 'draft' }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/workflows') return ok(route, [workflow])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-e2e/runs')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('생산', { timeout: 15_000 })
  await expect(page.getByRole('tab', { name: '실행', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '실행 시작' })).toBeVisible()
  await expect(page.getByRole('button', { name: '지금 공정도 발행' })).toBeVisible()
  await expect(page.getByRole('button', { name: '시작', exact: true })).toBeVisible()
  await expect(page.getByText('이 공정도의 실행이 아직 없습니다.', { exact: false })).toBeVisible()
  await page.getByRole('tab', { name: '흐름 실행' }).click()
  await expect(page.getByRole('button', { name: '흐름 실행 시작' })).toBeVisible()
  await page.getByRole('tab', { name: '작업지시 (0)' }).click()
  await expect(page.getByRole('heading', { name: '새 작업지시' })).toBeVisible()
})
