import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Company expenses (ADR-122): a monthly expense waits until it is written from its plan, and then shows in the expenses and the cash
// book. Self-made fixtures.
test('expenses: a monthly expense is written from its plan', async ({ page }) => {
  const projectId = 'prj-expense'
  const sent: Record<string, unknown>[] = []
  const today = new Date().toISOString().slice(0, 10)
  const month = today.slice(0, 7)
  const plan = { expensePlanId: 'p1', planName: 'Rent', category: 'rent', amount: 1000000, dayOfMonth: Number(today.slice(8)), method: 'bank_transfer',
    payee: 'Landlord', firstMonth: month, lastMonth: null, version: 0 }
  const expenses: Record<string, unknown>[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (await answerAuth(route, url.pathname)) return
    if (url.pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (url.pathname === '/api/period-closes') return ok(route, { closedThrough: null, latestClosable: month, canClose: true, events: [] })
    if (url.pathname === '/api/expense-plans' && request.method() === 'POST') {
      sent.push(request.postDataJSON() as Record<string, unknown>)
      return ok(route, { ...plan, expensePlanId: 'p2', waiting: [] })
    }
    if (url.pathname === '/api/expense-plans') return ok(route, [{ ...plan, waiting: expenses.length ? [] : [{ month, dueOn: today, late: false }] }])
    if (url.pathname === '/api/company-expenses' && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push(body)
      expenses.push({ ...body, expenseId: 'e1', expenseNumber: 'EX-0001', status: 'recorded', cancelReason: null })
      return ok(route, expenses[0])
    }
    if (url.pathname === '/api/company-expenses') return ok(route, expenses)
    if (url.pathname === '/api/cash-book') {
      return ok(route, { moneyIn: 0, moneyOut: expenses.length ? 1050000 : 0, methods: expenses.length ? [{ method: 'bank_transfer', moneyIn: 0, moneyOut: 1050000 }] : [],
        entries: expenses.length ? [{ date: today, kind: 'expense', number: 'EX-0001', who: 'Landlord', category: 'rent', method: 'bank_transfer', moneyIn: 0,
          moneyOut: 1050000 }] : [] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/expenses`)
  await expect(page.getByText('No money moved in this period.')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: `Write Rent for ${month}` }).click()
  const form = page.getByRole('form', { name: 'New expense' })
  await expect(form.getByText(`For Rent, ${month}.`)).toBeVisible()
  await expect(form.getByLabel('Expense category')).toHaveValue('rent')
  await form.getByLabel('Amount').fill('1.5')
  await form.getByRole('button', { name: 'Write expense' }).click()
  await expect(form.getByRole('alert')).toHaveText('Enter the amount in whole won, more than 0.')
  await form.getByLabel('Amount').fill('1,050,000')
  await form.getByRole('button', { name: 'Write expense' }).click()
  await expect(form.getByText('EX-0001 is written.')).toBeVisible()
  expect(sent[0]).toMatchObject({ projectId, amount: 1050000, category: 'rent', payee: 'Landlord', expensePlanId: 'p1', planMonth: month, spentOn: today,
    requestId: expect.any(String) })
  await expect(page.getByRole('table', { name: 'Waiting to be written' })).toHaveCount(0)
  await expect(page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /EX-0001/ })).toContainText(`for ${month}`)
  await expect(page.getByRole('table', { name: 'Cash book', exact: true }).getByRole('row', { name: /EX-0001/ })).toContainText('1,050,000')

  await page.getByRole('button', { name: 'Add monthly expense' }).click()
  const added = page.getByRole('form', { name: 'New monthly expense' })
  await added.getByLabel('Name').fill('Phone')
  await added.getByLabel('Amount').fill('50000')
  await added.getByLabel('Day of the month').fill('31')
  await added.getByRole('button', { name: 'Save' }).click()
  await expect(added).toHaveCount(0)
  expect(sent[1]).toMatchObject({ planName: 'Phone', amount: 50000, dayOfMonth: 31, firstMonth: month, lastMonth: null })
  await expectAccessible(page)
  // It fits a phone: the tables scroll inside their own frame.
  await page.setViewportSize({ width: 390, height: 800 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await expectAccessible(page)
})
