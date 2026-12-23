import { expect, test, type Page } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// A statement whose title row no reader knows (ADR-098 decision 6), with made-up rows: the person picks the columns, and the
// browser remembers only the column numbers for the next file of that shape.
const file = (text: string) => ({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
const statement = '때,얼마,누가,말\n2041-09-01,"5,000",Bakery Co,Sept\n'

async function open(page: Page, sent: { rows: Record<string, string>[] }[]) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/customer-payments/bank-import') {
      sent.push(request.postDataJSON() as (typeof sent)[number])
      return ok(route, { dryRun: true, matched: 0, recorded: 0, already: 0, unmatched: 1, errors: 0, rows: [{ row: 1,
        receivedOn: '2041-09-01', amount: 5000, depositor: 'Bakery Co', status: 'unmatched', partnerId: null, partnerName: null,
        candidates: [], paymentNumber: null, message: null }] })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj-columns/billing/receivables')
  return page.getByRole('region', { name: 'Bank deposits' })
}

test('pick the columns of a statement, and find them picked the next time', async ({ page }) => {
  const sent: { rows: Record<string, string>[] }[] = []
  const panel = await open(page, sent)
  await panel.getByLabel('Bank statement file').setInputFiles(file(statement))
  const picker = panel.getByRole('group', { name: 'Choose the columns' })
  await expect(picker).toBeVisible()
  // The wrong column for the amount is refused.
  await picker.getByLabel('Date column').selectOption({ label: '1. 때' })
  await picker.getByLabel('Deposit amount column').selectOption({ label: '3. 누가' })
  await picker.getByLabel('Depositor column').selectOption({ label: '3. 누가' })
  await picker.getByRole('button', { name: 'Read with these columns' }).click()
  await expect(picker.getByRole('alert')).toHaveText('Those columns hold no dates and amounts.')
  expect(sent).toEqual([])
  await picker.getByLabel('Deposit amount column').selectOption({ label: '2. 얼마' })
  await picker.getByLabel('Memo column').selectOption({ label: '4. 말' })
  await picker.getByRole('button', { name: 'Read with these columns' }).click()
  await expect(panel.getByRole('table', { name: 'Deposits' })).toContainText('Bakery Co')
  expect(sent[0].rows).toEqual([{ receivedOn: '2041-09-01', amount: '5,000', depositor: 'Bakery Co', memo: 'Sept',
    partnerId: null }])
  const kept = await page.evaluate(() => localStorage.getItem('flowmat.statement-columns') ?? '')
  for (const content of ['Bakery', '5,000', '2041', 'Sept']) expect(kept).not.toContain(content)

  await page.reload()
  await panel.getByLabel('Bank statement file').setInputFiles(file(statement))
  await expect(panel).toContainText('Read with the columns chosen for a file like this.')
  await expect(panel.getByRole('table', { name: 'Deposits' })).toContainText('Bakery Co')
  await expect(picker).toHaveCount(0)
  await panel.getByRole('button', { name: 'Choose the columns again' }).click()
  await expect(picker).toBeVisible()
  await expect(panel.getByRole('table', { name: 'Deposits' })).toHaveCount(0)
})

// Columns picked again give other rows: nothing chosen or ticked for the earlier ones stays.
for (const side of [
  { name: 'deposit', path: 'receivables', api: '/api/customer-payments/bank-import', region: 'Bank deposits', input: 'Bank statement file',
    amount: 'Deposit amount column', who: 'Depositor column', select: 'Customer of deposit 1', tick: 'Record deposit 1 too' },
  { name: 'withdrawal', path: 'payables', api: '/api/supplier-payments/bank-import', region: 'Bank withdrawals',
    input: 'Bank statement file for payments', amount: 'Withdrawal amount column', who: 'Payee column',
    select: 'Supplier of withdrawal 1', tick: 'Record withdrawal 1' },
]) {
  test(`picking ${side.name} columns again starts over`, async ({ page }) => {
    const partner = (partnerId: string, partnerName: string) => ({ partnerId, partnerName, projectId: 'prj-again',
      customer: true, supplier: true, active: true, version: 0 })
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const request = route.request()
      const { pathname } = new URL(request.url())
      if (await answerAuth(route, pathname)) return
      if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
      if (pathname === '/api/partners') return ok(route, [partner('p-a', 'Alpha'), partner('p-b', 'Beta')])
      if (pathname === side.api) {
        const row = { row: 1, receivedOn: '2041-09-01', paidOn: '2041-09-01', amount: 5000, depositor: 'x', payee: 'x',
          status: side.name === 'deposit' ? 'match' : 'unmatched', partnerId: side.name === 'deposit' ? 'p-a' : null,
          partnerName: null, candidates: [], paymentNumber: null, message: null, needsConfirmation: false,
          duplicateOf: side.name === 'deposit' ? 'RCV-0001' : null }
        // A supplier the screen sent comes back as matched.
        const sentTo = (request.postDataJSON() as { rows: { partnerId: string | null }[] }).rows[0].partnerId
        return ok(route, { dryRun: true, matched: 1, recorded: 0, already: 0, unmatched: 0, errors: 0,
          rows: [sentTo ? { ...row, status: 'match', partnerId: sentTo } : row] })
      }
      return ok(route, [])
    })
    await mockedLogin(page)
    await page.goto(`/projects/prj-again/billing/${side.path}`)
    const panel = page.getByRole('region', { name: side.region })
    const picker = panel.getByRole('group', { name: 'Choose the columns' })
    const pick = async (who: string) => {
      await picker.getByLabel('Date column').selectOption({ label: '1. 때' })
      await picker.getByLabel(side.amount).selectOption({ label: '2. 얼마' })
      await picker.getByLabel(side.who).selectOption({ label: who })
      await picker.getByRole('button', { name: 'Read with these columns' }).click()
      await expect(picker).toHaveCount(0)
    }
    await panel.getByLabel(side.input).setInputFiles(file('때,얼마,누가,말\n2041-09-01,5000,Alpha,Beta\n'))
    await pick('3. 누가')
    if (side.name === 'deposit') await panel.getByLabel(side.tick).check()
    else await panel.getByLabel(side.select).selectOption('p-a')
    await expect(panel.getByLabel(side.tick)).toBeChecked()
    await panel.getByRole('button', { name: 'Choose the columns again' }).click()
    await pick('4. 말')
    await expect(panel.getByLabel(side.tick)).not.toBeChecked()
    if (side.name === 'withdrawal') await expect(panel.getByLabel(side.select)).toHaveValue('')
  })
}
