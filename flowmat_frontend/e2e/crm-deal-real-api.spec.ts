import { expect, test } from '@playwright/test'
import { disposableProject } from './support/disposableProject'

test.skip(process.env.REAL_API_E2E !== '1' || process.env.FLOWMAT_FEATURE_E2E_DISPOSABLE !== '1',
  'Requires an explicitly disposable backend database')
test.use({ viewport: { width: 1600, height: 1000 }, trace: 'off', locale: 'en-US' })

/**
 * CRM-lite to a won deal (docs/architecture/adr/ADR-060-crm-lite.md): a deal is added for a customer, a call with a next step is
 * logged, the quote is written from the deal on the sales screen and linked back, and once the quote is confirmed the deal is closed
 * as won.
 */
test('crm: a deal leads to a quote that is confirmed and the deal is won', async ({ page }) => {
  test.setTimeout(120_000)
  const fixture = await disposableProject(page, 'Crm-journey')
  const { projectId, api } = fixture
  let completed = false
  try {
    const tag = Date.now().toString(36).toUpperCase()
    const customer = (await api<{ partnerId: string }>('POST', '/partners', { projectId, partnerName: `Corner Bakery ${tag}`,
      customer: true })).partnerId
    const bread = (await api<{ itemId: string }>('POST', '/items', { projectId, itemCode: `CR-BREAD-${tag}`, itemName: 'Bread',
      itemType: 'finished_good', unitId: 'unit_ea' })).itemId

    await page.goto(`/projects/${projectId}/crm`)
    const newDeal = page.getByRole('form', { name: 'New deal' })
    await newDeal.getByRole('combobox', { name: 'Customer', exact: true }).selectOption(customer, { timeout: 15_000 })
    await newDeal.getByLabel('Title').fill('Weekly bread')
    await newDeal.getByLabel('Expected amount (won)').fill('480000')
    await newDeal.getByRole('button', { name: 'Add deal' }).click()
    const panel = page.getByRole('region', { name: 'Deal OPP-0001' })
    const log = panel.getByRole('form', { name: 'Log an activity' })
    await log.getByLabel('What happened').fill('Asked for 200 loaves a week')
    await log.getByLabel('Next step').fill('Send the quote')
    await log.getByRole('button', { name: 'Log activity' }).click()
    await expect(page.getByRole('region', { name: 'Next steps' })).toContainText('Send the quote')

    await panel.getByRole('link', { name: 'Write a quote' }).click()
    const quote = page.getByRole('form', { name: 'New quote' })
    await expect(quote.getByRole('combobox', { name: 'Customer', exact: true })).toHaveValue(customer)
    await quote.getByLabel('Line 1 item').selectOption(bread)
    await quote.getByLabel('Line 1 quantity').fill('200')
    await quote.getByLabel('Line 1 unit price').fill('2400')
    await quote.getByRole('button', { name: 'Add quote' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'The quote is linked to OPP-0001.' })).toBeVisible()
    const deals = await api<{ opportunityId: string; salesOrderId: string; stage: string }[]>('GET', `/opportunities?projectId=${projectId}`)
    expect(deals[0].stage).toBe('proposal')
    await api('POST', `/sales-orders/${deals[0].salesOrderId}/confirm`, { expectedVersion: 0 })

    await page.getByRole('link', { name: 'Back to the deals' }).click()
    await page.getByRole('region', { name: 'Proposal' }).getByRole('button', { name: /OPP-0001/ }).click()
    await expect(page.getByRole('region', { name: 'Deal OPP-0001' }).getByRole('note')).toHaveText('Quote SO-0001 · Confirmed')
    await page.getByRole('button', { name: 'Close as won' }).click()
    await expect(page.getByRole('region', { name: 'Won' }).getByRole('button', { name: /OPP-0001/ })).toBeVisible()
    const won = await api<{ stage: string; orderStatus: string }>('GET', `/opportunities/${deals[0].opportunityId}`)
    expect(won).toMatchObject({ stage: 'won', orderStatus: 'confirmed' })
    completed = true
  } finally {
    await fixture.dispose(completed)
  }
})
