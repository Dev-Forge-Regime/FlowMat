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
