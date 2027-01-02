import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// The saved company details arrive after the screen: nothing can be typed that their arrival would replace.
test('company details are written only once the saved ones have arrived', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const pathname = mockedPath(route.request())
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/billing-profiles/prj') {
      await held
      return ok(route, { projectId: 'prj', companyName: 'Saved Mill', businessNumber: '220-81-62517', representative: 'Kim',
        address: '1 Mill Road', businessType: '', businessItem: '', email: '', version: 1 })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto('/projects/prj/billing')
  const form = page.getByRole('form', { name: 'Company details' })
  await expect(form.getByLabel('Company name')).toBeDisabled()
  await expect(form.getByRole('button', { name: 'Save company details' })).toBeDisabled()
  release()
  await expect(form.getByLabel('Company name')).toHaveValue('Saved Mill')
  await form.getByLabel('Company name').fill('New Mill')
  await expect(form.getByLabel('Company name')).toHaveValue('New Mill')
})

// Somebody else saves while the details are being typed: a read in the background neither drops what was typed nor lets it go over
// theirs, and after the 409 what changed is shown before it is saved again.
test('company details somebody else saved meanwhile are shown, and what was typed stays', async ({ page }) => {
  const path = '/api/billing-profiles/prj'
  let saved: Record<string, unknown> = { projectId: 'prj', companyName: 'Saved Mill', businessNumber: '220-81-62517', representative: 'Kim',
    address: null, businessType: null, businessItem: null, email: null, version: 1 }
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
      const { expectedVersion, ...details } = request.postDataJSON() as Record<string, unknown>
      sent.push({ expectedVersion, ...details })
      if (expectedVersion !== saved.version) {
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
          message: 'The company\'s details changed since they were opened; reload them and try again.' }) })
      }
      saved = { projectId: 'prj', ...details, version: Number(saved.version) + 1 }
      return ok(route, saved)
    }
    return ok(route, [])
  })
  await page.clock.install()
  await mockedLogin(page)
  await page.goto('/projects/prj/billing')
  const form = page.getByRole('form', { name: 'Company details' })
  const name = form.getByLabel('Company name')
  await expect(name).toHaveValue('Saved Mill')
  await name.fill('New Mill')

  saved = { ...saved, address: '1 Mill Road', version: 2 }
  const before = reads
  // Past the time a read counts as fresh, the window coming back reads again.
  await page.clock.fastForward(31_000)
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => reads).toBeGreaterThan(before)
  await expect(name).toHaveValue('New Mill')

  await form.getByRole('button', { name: 'Save company details' }).click()
  await expect(form.getByRole('alert')).toContainText('changed since they were opened')
  expect(sent.at(-1)).toMatchObject({ expectedVersion: 1, companyName: 'New Mill' })
  await form.getByRole('button', { name: 'Read it again' }).click()
  await expect(form.getByRole('status')).toContainText('Address — → 1 Mill Road')
  await expect(name).toHaveValue('New Mill')
  await form.getByRole('button', { name: 'Save company details' }).click()
  await expect(form.getByRole('status')).toHaveText('Saved.')
  expect(sent.at(-1)).toMatchObject({ expectedVersion: 2, companyName: 'New Mill', address: '1 Mill Road' })

  // Saved again straight away, from the version just saved.
  await name.fill('Newer Mill')
  await form.getByRole('button', { name: 'Save company details' }).click()
  await expect(form.getByRole('status')).toHaveText('Saved.')
  expect(sent.at(-1)).toMatchObject({ expectedVersion: 3, companyName: 'Newer Mill' })
})
