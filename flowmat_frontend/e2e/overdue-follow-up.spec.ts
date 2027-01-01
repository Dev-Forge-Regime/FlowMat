import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// Overdue follow-up (ADR-113): a broken promise comes first and is marked, a contact is recorded and taken back, and the reminder
// holds only what is past due, with the account typed for the sheet.
test('overdue follow-up: record a promise and print a reminder', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2041-09-20T09:00:00Z'))
  const projectId = 'prj-late'
  const sent: Record<string, unknown>[] = []
  const base = { projectId, method: 'phone', createdBy: 'demo-owner', cancelledAt: null as string | null, cancelReason: null as string | null }
  const contacts = [{ ...base, contactId: 'c1', partnerId: 'bakery', contactedOn: '2041-09-10', note: 'Next week', pastDueAmount: 11000,
    promisedOn: '2041-09-17' as string | null, promisedAmount: 5000 as number | null }]
  const promise = () => contacts.find((one) => !one.cancelledAt && one.promisedOn)
  const invoice = (invoiceNumber: string, partnerId: string, dueDate: string, balance: number) => ({ invoiceId: invoiceNumber, projectId,
    invoiceNumber, partnerId, partnerName: 'Bakery', issueDate: '2041-08-01', dueDate, balance, totalAmount: balance, status: 'issued', companyName: 'Mill' })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (await answerAuth(route, path)) return
    if (path === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (path === '/api/overdue-customers') {
      return ok(route, [{ partnerId: 'bakery', partnerName: 'Bakery', pastDueAmount: 11000, pastDueInvoices: 2, oldestDueDate: '2041-08-31',
        lastContact: contacts.find((one) => !one.cancelledAt) ?? null, lastPromise: promise() ?? null, promiseBroken: promise()?.contactId === 'c1' },
      { partnerId: 'cafe', partnerName: 'Cafe', pastDueAmount: 33000, pastDueInvoices: 1, oldestDueDate: '2041-09-01', lastContact: null, lastPromise: null, promiseBroken: false }])
    }
    if (path === '/api/collection-contacts' && request.method() === 'POST') {
      const body = request.postDataJSON()
      sent.push(body)
      contacts.unshift({ ...base, ...body, contactId: `c${contacts.length + 1}`, pastDueAmount: 11000 })
      return ok(route, contacts[0])
    }
    if (path === '/api/collection-contacts/c2/cancel') {
      Object.assign(contacts[0], { cancelledAt: '2041-09-20T09:00:00Z', cancelReason: request.postDataJSON().reason })
      return ok(route, contacts[0])
    }
    if (path === '/api/collection-contacts') return ok(route, contacts)
    if (path === '/api/sales-invoices/open') {
      return ok(route, [invoice('INV-0002', 'bakery', '2041-09-15', 1000), invoice('INV-0001', 'bakery', '2041-08-31', 10000),
        invoice('INV-0003', 'bakery', '2041-09-30', 700), invoice('INV-0004', 'cafe', '2041-09-01', 33000)])
    }
    if (path.startsWith('/api/billing-profiles/')) return ok(route, { projectId, companyName: 'Mill Works', businessNumber: '123-45-67891', email: 'pay@mill.test' })
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/billing/collections`)
  const list = page.getByRole('table', { name: 'Overdue follow-up' })
  const bakery = list.getByRole('row', { name: /^Bakery/ })
  await expect(bakery).toContainText('5,000 by 2041-09-17 · not kept', { timeout: 15_000 })
  await expect(list.getByRole('row', { name: /^Cafe/ })).toContainText('Not yet')

  await bakery.getByRole('button', { name: 'Contacts with Bakery' }).click()
  const panel = page.getByRole('region', { name: 'Contacts with Bakery' })
  await panel.getByLabel('Promised amount').fill('12,000')
  await panel.getByRole('button', { name: 'Record contact' }).click()
  await expect(panel.getByRole('alert')).toHaveText('Promise whole won, more than 0 and at most 11,000.')
  await panel.getByLabel('Promised amount').fill('6,000')
  await panel.getByLabel('Promised by').fill('2041-09-25')
  await panel.getByRole('button', { name: 'Record contact' }).click()
  await expect(bakery).toContainText('6,000 by 2041-09-25')
  await expect(bakery).not.toContainText('not kept')
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ partnerId: 'bakery', contactedOn: '2041-09-20', method: 'phone', promisedOn: '2041-09-25', promisedAmount: 6000, note: null })

  await panel.getByLabel('Reason to cancel the contact of 2041-09-20').fill('Wrong customer')
  await panel.getByRole('button', { name: 'Cancel', exact: true }).first().click()
  await expect(panel.getByText('Cancelled: Wrong customer')).toBeVisible()
  await expect(bakery).toContainText('not kept')

  // Asked again with no answer: that is the last contact, and the broken promise still shows.
  await panel.getByRole('button', { name: 'Record contact' }).click()
  await expect(bakery).toContainText('2041-09-20 · Phone')
  await expect(bakery).toContainText('5,000 by 2041-09-17 · not kept')

  await bakery.getByRole('link', { name: 'Reminder' }).click()
  const sheet = page.getByRole('table', { name: 'Invoices past due' })
  await expect(sheet.locator('tbody tr')).toHaveText([/INV-0001.*20.*10,000/, /INV-0002.*5.*1,000/])
  await expect(sheet.locator('tfoot')).toContainText('11,000')
  await page.getByLabel('Account to pay into').fill('KB 123-456')
  await expect(page.getByRole('definition').filter({ hasText: 'KB 123-456' })).toBeVisible()
})
