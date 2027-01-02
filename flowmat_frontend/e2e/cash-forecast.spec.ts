import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// The cash forecast (ADR-112): weeks with what is invoiced and estimated, and the balance carried from the one typed.
test('cash forecast: the week the money runs short', async ({ page }) => {
  const projectId = 'prj-cash'
  const asked: string[] = []
  const flow = (invoicedIn: number, estimatedIn: number, invoicedOut: number, estimatedOut: number) => ({ invoicedIn, estimatedIn, invoicedOut, estimatedOut })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const url = new URL(route.request().url())
    if (await answerAuth(route, url.pathname)) return
    if (url.pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (url.pathname === '/api/cash-forecast') {
      asked.push(url.searchParams.get('weeks') ?? '')
      return ok(route, { today: '2041-09-20', overdue: flow(900, 0, 0, 0), later: flow(0, 0, 0, 0), undated: flow(0, 70, 0, 0), unappliedIn: 40,
        unappliedOut: 0, unpricedLines: 2, weeks: [{ from: '2041-09-20', to: '2041-09-26', flow: flow(1000, 500, 300, 0) },
          { from: '2041-09-27', to: '2041-10-03', flow: flow(0, 2000, 3000, 0) }] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/cash`)
  const weeks = page.getByRole('table', { name: 'Cash forecast' })
  await expect(weeks.getByRole('row')).toHaveCount(3, { timeout: 15_000 })
  await expect(weeks).not.toContainText('Balance')
  await expect(page.getByRole('table', { name: 'Not in the weeks' }).getByRole('row', { name: /Past due/ })).toContainText('900')
  await expect(page.getByText('40 received is on no invoice yet')).toBeVisible()

  await page.getByLabel('Bank balance today').fill('1,000')
  await expect(weeks.getByRole('row', { name: /2041-09-27/ })).toContainText('1,200')
  await expect(page.getByText(/^Short by/)).toHaveCount(0)
  await page.getByLabel('With estimates').uncheck()
  await expect(page.getByText('Short by 1,300 in the week of 2041-09-27.')).toBeVisible()
  await expect(weeks).not.toContainText('estimated')
  await page.getByLabel('Bank balance today').fill('1.5')
  await expect(page.getByRole('alert')).toHaveText('Enter the balance in whole won.')

  await page.getByRole('combobox', { name: 'Weeks' }).selectOption('13')
  await expect.poll(() => asked.at(-1)).toBe('13')
  await expectAccessible(page)
  // It fits a phone: the tables scroll inside their own frame.
  await page.setViewportSize({ width: 390, height: 800 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await expectAccessible(page)
})
