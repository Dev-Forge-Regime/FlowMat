import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// 수주 손익(ADR-077): 누를 때만 묻고, 이번 달을 기본 기간으로 보내며, 원가를 모르는 줄은 이익을 비우고, 소유자가 아니면 그렇다고 말한다.
test('sales margins: open on demand, period sent, unknown cost left out, owner only', async ({ page }) => {
  const projectId = 'prj-mg'
  const asked: { from: string | null; to: string | null }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  let owner = true
  const margins = [
    { salesOrderId: 'so-2', orderNumber: 'SO-0002', partnerName: 'Cafe', status: 'confirmed', revenue: 3000, cost: 0, margin: null,
      costComplete: false, lines: [{ orderLineId: 'l-2', lineNo: 1, itemCode: 'CK', itemName: 'cake', unitCode: 'ea', quantity: 1,
        revenue: 3000, cost: 0, costComplete: false, basis: 'unknown' }] },
    { salesOrderId: 'so-1', orderNumber: 'SO-0001', partnerName: 'Bakery', status: 'confirmed', revenue: 5000, cost: 2100, margin: 2900,
      costComplete: true, lines: [{ orderLineId: 'l-1', lineNo: 1, itemCode: 'BR', itemName: 'bread', unitCode: 'ea', quantity: 5,
        revenue: 5000, cost: 2100, costComplete: true, basis: 'mixed' }] },
  ]
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    const { searchParams } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications', '/api/partners', '/api/items',
      '/api/sales-orders', '/api/sales-returns', '/api/sales-shipments', '/api/sales-prices',
      '/api/sales-order-plan-suggestions'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/sales-margins') {
      asked.push({ from: searchParams.get('from'), to: searchParams.get('to') })
      if (!owner) {
        return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
          message: 'Forbidden' }) })
      }
      return ok(route, margins)
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await page.clock.setFixedTime(new Date('2041-09-17T09:00:00Z'))
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  await expect(page.getByRole('button', { name: 'Show margins' })).toBeVisible({ timeout: 15_000 })
  expect(asked).toEqual([])

  await page.getByRole('button', { name: 'Show margins' }).click()
  const panel = page.getByRole('region', { name: 'Margins' })
  await expect(panel.getByRole('status')).toHaveText('Revenue 8,000, cost 2,100, margin — · some cost is unknown')
  const table = panel.getByRole('table', { name: 'Margins by order' })
  await expect(table.getByRole('row', { name: /bread/ })).toContainText('2,900 (58%)')
  await expect(table.getByRole('row', { name: /bread/ })).toContainText('Runs and item price')
  await expect(table.getByRole('row', { name: /cake/ })).toContainText('0+?')
  expect(asked[0]).toEqual({ from: '2041-09-01', to: '2041-09-17' })

  // 소유자가 아니면 금액 대신 그렇다고 말한다.
  owner = false
  await panel.getByLabel('Shipped from').fill('2041-08-01')
  await expect(panel.getByRole('alert')).toHaveText('Only the project owner sees margins.')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
