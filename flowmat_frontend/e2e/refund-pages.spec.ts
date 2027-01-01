import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/** Refunds of customers and suppliers a page at a time, against a mocked API (docs/architecture/adr/ADR-103-list-paging.md). */
for (const side of [
  { path: '/api/supplier-refunds', screen: 'billing/payables', region: 'Money back from suppliers', search: 'Search money back', none: 'No money back matches.', status: 'recorded' },
  { path: '/api/customer-refunds', screen: 'billing/receivables', region: 'Refunds', search: 'Search refunds', none: 'No refunds match.', status: 'issued' },
]) {
  test(`${side.region}: pages, is found by either number and is never read whole`, async ({ page }) => {
    const refunds = Array.from({ length: 130 }, (_, index) => 130 - index).map((n) => ({ refundId: `r${n}`, refundNumber: `REF-${String(n).padStart(4, '0')}`,
      status: side.status, paymentId: `p${n}`, paymentNumber: `PAY-${String(n + 500).padStart(4, '0')}`, refundedOn: '2041-09-06', partnerName: 'Mill Co',
      amount: 1000, method: 'bank_transfer', reason: 'Overpaid', cancelReason: null }))
    const whole: string[] = []
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const pathname = mockedPath(route.request())
      if (await answerAuth(route, pathname)) return
      if (new URL(route.request().url()).pathname === side.path) whole.push(route.request().url())
      return ok(route, pathname === side.path ? refunds : [])
    })
    await mockedLogin(page)
    await page.goto(`/projects/prj-refunds/${side.screen}`)
    const section = page.getByRole('region', { name: side.region, exact: true })
    const rows = section.getByRole('table').getByRole('row')
    await expect(rows).toHaveCount(101)
    await section.getByRole('button', { name: 'Show more' }).click()
    await expect(rows).toHaveCount(131)
    await section.getByLabel(side.search).fill('pay-0507')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(1)).toContainText('REF-0007')
    await section.getByLabel(side.search).fill('nothing')
    await expect(section.getByText(side.none)).toBeVisible()
    await expect(section.getByLabel(side.search)).toHaveValue('nothing')
    expect(whole).toEqual([])
  })
}
