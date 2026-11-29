import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

type Partner = Record<string, unknown> & { partnerId: string; partnerName: string; version: number }

// The partner screen (ADR-051): a wrong business number is stopped before it is sent; a partner that is both a customer
// and a supplier is listed under either role; an edit is sent from the version it was opened at and a switched-off
// partner leaves the list until asked for.
test('partners: add, filter by role, switch off', async ({ page }) => {
  const projectId = 'prj-partners'
  const partners: Partner[] = []
  const sent: { method: string; body: Record<string, unknown> }[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const formatted = (digits: unknown) =>
    typeof digits === 'string' ? `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}` : null
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    // The home page the login lands on.
    if (request.method() === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) {
      return ok(route, [])
    }
    if (request.method() === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/partners' && request.method() === 'GET') return ok(route, partners)
    if (pathname === '/api/partners' && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ method: 'POST', body })
      const created: Partner = { ...body, partnerId: `partner-${partners.length + 1}`, partnerName: String(body.partnerName),
        businessNumber: formatted(body.businessNumber), active: true, version: 0, createdBy: 'demo-owner',
        createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null }
      partners.push(created)
      return ok(route, created)
    }
    const one = partners.find((partner) => pathname === `/api/partners/${partner.partnerId}`)
    if (one && request.method() === 'PUT') {
      const body = request.postDataJSON() as Record<string, unknown>
      sent.push({ method: 'PUT', body })
      Object.assign(one, body, { businessNumber: formatted(body.businessNumber), version: one.version + 1 })
      return ok(route, one)
    }
    unexpectedApi.push(`${request.method()} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/partners`)
  await expect(page.getByText('No partners yet. Add the first one on the right.')).toBeVisible({ timeout: 15_000 })

  const form = page.getByRole('form', { name: 'New partner' })
  await form.getByLabel('Name').fill('Mill Co')
  await form.getByLabel('Supplier').check()
  await form.getByLabel('Business number').fill('220-81-62518')
  await form.getByRole('button', { name: 'Add partner' }).click()
  await expect(form.getByRole('alert')).toHaveText(
    'Business number 220-81-62518 does not pass its check digit; check it against the registration.')
  expect(sent).toEqual([])

  await form.getByLabel('Business number').fill('220-81-62517')
  await form.getByLabel('Payment terms (days)').fill('30')
  await form.getByRole('button', { name: 'Add partner' }).click()
  const list = page.getByRole('table', { name: 'Partners' })
  await expect(list.getByRole('row', { name: /Mill Co/ }).getByRole('cell'))
    .toHaveText(['—', 'Mill Co', 'Customer · Supplier', '220-81-62517', '—', '—', 'active', 'Edit'])
  expect(sent[0]).toEqual({ method: 'POST', body: expect.objectContaining({ projectId, partnerName: 'Mill Co', customer: true,
    supplier: true, businessNumber: '2208162517', paymentTermsDays: 30 }) })

  await form.getByLabel('Name').fill('Bakery')
  await form.getByLabel('Supplier').uncheck()
  await form.getByRole('button', { name: 'Add partner' }).click()
  await expect(list.getByRole('row', { name: /Bakery/ })).toBeVisible()

  await page.getByLabel('Role').selectOption('supplier')
  await expect(list.getByRole('row')).toHaveCount(2)
  await expect(list.getByRole('row', { name: /Mill Co/ })).toBeVisible()
  await page.getByLabel('Role').selectOption('')

  await list.getByRole('button', { name: 'Edit Mill Co' }).click()
  const edit = page.getByRole('form', { name: 'Edit partner Mill Co' })
  await edit.getByLabel('Phone').fill('02-123-4567')
  await edit.getByLabel('Active').uncheck()
  await edit.getByRole('button', { name: 'Save partner' }).click()
  await expect(list.getByRole('row', { name: /Mill Co/ })).toHaveCount(0)
  expect(sent[2]).toEqual({ method: 'PUT', body: expect.objectContaining({ partnerName: 'Mill Co', phone: '02-123-4567',
    active: false, expectedVersion: 0 }) })

  await page.getByLabel('Show switched-off partners').check()
  await expect(list.getByRole('row', { name: /Mill Co/ })).toContainText('switched off')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
