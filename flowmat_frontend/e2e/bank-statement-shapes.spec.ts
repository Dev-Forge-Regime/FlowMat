import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// A bank's ".xls" that is a web page (ADR-098), with made-up rows: notice lines above, rows written without their opening tag,
// a title of two lines, a total below, and EUC-KR. The browser reads it, so it is checked here and not in a unit test.
const page1 = (charset: string) => `<html><head><meta http-equiv="Content-Type" content="text/html; charset=${charset}"></head><body>
<script>document.title = 'ran'</script>
<table><tr><td>menu</td></tr></table>
<table>
<tr><td colspan="4">statement</td></tr>
<tr><th rowspan="2">date</th><th colspan="2">amount</th><th rowspan="2">payee</th></tr>
<tr><th>withdrawal</th><th>deposit</th></tr>
<td>2041-09-01</td><td>33,000</td><td></td><td>@&nbsp;Mill</td></tr>
<td>2041-09-02</td><td></td><td>500</td><td>Bakery</td></tr>
<tr><td>total</td><td>33,000</td><td>500</td><td></td></tr>
</table></body></html>`

test('a web-page .xls from a bank is read as its table', async ({ page }) => {
  const sent: { rows: { paidOn: string; amount: string; payee: string }[] }[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/supplier-payments/bank-import') {
      sent.push(request.postDataJSON() as (typeof sent)[number])
      return ok(route, { dryRun: true, matched: 0, recorded: 0, already: 0, unmatched: 1, errors: 0, rows: [{ row: 1,
        paidOn: '2041-09-01', amount: 33000, payee: 'Mill Co', status: 'unmatched', partnerId: null, partnerName: null,
        candidates: [], paymentNumber: null, message: null, needsConfirmation: false, duplicateOf: null }] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-shapes/billing/payables')
  const panel = page.getByRole('region', { name: 'Bank withdrawals' })
  await panel.locator('input[type=file]').setInputFiles({ name: 'statement.xls', mimeType: 'application/vnd.ms-excel',
    // The payee's first two letters are written as EUC-KR bytes, as the page says it is.
    buffer: Buffer.concat(page1('euc-kr').split('@').flatMap((part, at) =>
      at === 0 ? [Buffer.from(part)] : [Buffer.from([0xbf, 0xb9, 0xbd, 0xc3]), Buffer.from(part)])) })
  await expect(panel.getByRole('table', { name: 'Withdrawals' })).toContainText('Mill Co')
  expect(sent[0].rows.map((row) => [row.paidOn, row.amount, row.payee])).toEqual([['2041-09-01', '33,000', '예시 Mill']])
  // Nothing in the page ran.
  expect(await page.title()).not.toBe('ran')
})
