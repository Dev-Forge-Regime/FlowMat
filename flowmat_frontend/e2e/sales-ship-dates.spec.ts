import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// The day a quote can leave (ADR-114): two lines of an item are asked as one, the day fills the due date, and a changed line
// takes the answer away. Self-made fixtures.
test('sales: a quote is given the day its quantity can leave', async ({ page }) => {
  const projectId = 'prj-ship'
  const asked: (string | null)[] = []
  const move = { documentId: 'd', partnerName: 'Mill', documentDate: '2041-03-09', date: '2041-03-09' }
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/items') return ok(route, [{ itemId: 'bread', projectId, itemCode: 'BREAD', itemName: 'Bread',
      itemType: 'finished_good', resourceCategory: null, resourceType: null, unitId: 'unit_ea', itemStatus: 'active', lotManageYn: 'N' }])
    if (pathname === '/api/projected-stock') {
      const quantity = new URL(request.url()).searchParams.get('quantity')
      asked.push(quantity)
      return ok(route, { itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'EA', today: '2041-03-01', available: 10,
        moves: [{ ...move, kind: 'order', number: 'SO-0001', partnerName: 'Bakery', date: '2041-03-01', documentDate: null, quantity: -8, balance: 2 },
          { ...move, kind: 'purchase', number: 'PO-0001', quantity: 20, balance: 22 },
          { ...move, kind: 'work_order', number: 'WO-0001', partnerName: 'Toast', date: '2041-03-10', documentDate: '2041-03-10', quantity: -3, balance: 19 },
          { ...move, kind: 'expiry', number: 'L-1', partnerName: null, date: '2041-03-12', documentDate: '2041-03-11', quantity: -4, balance: 15 }],
        uncertain: [{ ...move, kind: 'purchase', number: 'PO-0002', date: null, documentDate: '2041-02-20', quantity: 50, balance: null },
          { ...move, kind: 'work_order', number: 'WO-0002', partnerName: 'Dough', date: null, documentDate: '2041-03-05', quantity: 9, balance: null }],
        shortOn: null, quantity: Number(quantity), earliestShipOn: Number(quantity) > 22 ? null : '2041-03-09',
        shipWindows: Number(quantity) > 22 ? [] : [{ from: '2041-03-09', to: '2041-03-11' }], uncountedWorkOrders: ['WO-0003'] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/sales`)
  const form = page.getByRole('form', { name: 'New quote' })
  const find = form.getByRole('button', { name: 'Find the ship date' })
  await expect(find).toBeDisabled()
  await form.getByLabel('Line 1 item').selectOption('bread')
  await form.getByLabel('Line 1 quantity').fill('3')
  await form.getByRole('button', { name: 'Add line' }).click()
  await form.getByLabel('Line 2 item').selectOption('bread')
  await form.getByLabel('Line 2 quantity').fill('4')
  await find.click()
  await expect(form.getByText('BREAD: 7 EA can leave on 2041-03-09.')).toBeVisible()
  expect(asked).toEqual(['7'])
  await form.getByText('Stock day by day').click()
  const table = form.getByRole('table', { name: 'Projected stock of BREAD' })
  await expect(table.getByRole('row', { name: /SO-0001/ })).toContainText('no date')
  await expect(table.getByRole('row', { name: /PO-0001/ })).toContainText('+20')
  await expect(table.getByRole('row', { name: /PO-0002/ })).toContainText('not counted')
  await expect(table.getByRole('row', { name: /WO-0001/ })).toContainText('(uses)')
  await expect(table.getByRole('row', { name: /WO-0002/ })).toContainText('planned for 2041-03-05')
  await expect(table.getByRole('row', { name: /LOT L-1 expires/ })).toContainText('good until 2041-03-11')
  await expect(form.getByText('Only until 2041-03-11, as stock expires or is needed after it.')).toBeVisible()
  await expect(form.getByText('are not counted: WO-0003')).toBeVisible()
  await form.getByRole('button', { name: 'Use 2041-03-09 as the due date' }).click()
  await expect(form.getByLabel('Due date')).toHaveValue('2041-03-09')

  await form.getByLabel('Line 2 quantity').fill('40')
  await expect(table).toHaveCount(0)
  await find.click()
  await expect(form.getByText('BREAD: no day is known for 43 EA. Buy or make more first.')).toBeVisible()
  await expect(form.getByRole('button', { name: /as the due date/ })).toHaveCount(0)
})
