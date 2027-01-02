import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// The account codes of the journal export (ADR-061) saved by two people at once: what was typed survives a read in the background
// and a 409, and is saved over what somebody else saved only after it was shown. Self-made fixtures.
test('billing: account codes somebody else saved meanwhile are shown, and what was typed stays', async ({ page }) => {
  const projectId = 'prj-codes'
  const path = `/api/accounting-profiles/${projectId}`
  let saved: Record<string, unknown> = { projectId, receivableAccount: '108', revenueAccount: '401', outputVatAccount: '255',
    purchaseAccount: '153', inputVatAccount: '135', payableAccount: '251', bankAccount: '103', cashAccount: '101',
    notesReceivableAccount: '110', notesPayableAccount: '252', badDebtAccount: '835', version: 1 }
  let reads = 0
  const sent: Record<string, unknown>[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === path && request.method() === 'GET') {
      reads += 1
      return ok(route, saved)
    }
    if (pathname === path) {
      const { expectedVersion, ...codes } = request.postDataJSON() as Record<string, unknown>
      sent.push({ expectedVersion, ...codes })
      if (expectedVersion !== saved.version) {
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
          message: 'The account codes changed since they were opened; reload them and try again.' }) })
      }
      saved = { projectId, ...codes, version: Number(saved.version) + 1 }
      return ok(route, saved)
    }
    return ok(route, [])
  })
  await page.clock.install()
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing`)
  const accounting = page.getByRole('region', { name: 'Accounting export' })
  await accounting.getByText('Account codes', { exact: true }).click()
  const form = accounting.getByRole('form', { name: 'Account codes' })
  const revenue = form.getByLabel('매출', { exact: true })
  await revenue.fill('4010')

  // Somebody else saves two codes, and the screen reads them in the background.
  saved = { ...saved, revenueAccount: '402', bankAccount: '1030', version: 2 }
  const before = reads
  // Past the time a read counts as fresh, the window coming back reads again.
  await page.clock.fastForward(31_000)
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => reads).toBeGreaterThan(before)
  await expect(revenue).toHaveValue('4010')

  await form.getByRole('button', { name: 'Save account codes' }).click()
  await expect(form.getByRole('alert')).toContainText('changed since they were opened')
  await expect(revenue).toHaveValue('4010')
  expect(sent.at(-1)).toMatchObject({ expectedVersion: 1, revenueAccount: '4010' })

  await form.getByRole('button', { name: 'Read it again' }).click()
  await expect(form.getByRole('status')).toContainText('매출 401 → 402, 보통예금 103 → 1030')
  await expect(revenue).toHaveValue('4010')
  await expect(form.getByLabel('보통예금', { exact: true })).toHaveValue('1030')
  await form.getByRole('button', { name: 'Save account codes' }).click()
  await expect(form.getByRole('status')).toHaveText('Saved.')
  expect(sent.at(-1)).toMatchObject({ expectedVersion: 2, revenueAccount: '4010', bankAccount: '1030' })
})
