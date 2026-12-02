import { expect, test } from '@playwright/test'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

// The partner import (ADR-063): a list saved from another program is read by its Korean headers and checked first; a line with
// a problem stops the save until it is left out; the rest is then saved in one go and the list shows it.
test('partner import: check a Korean list, leave out the wrong line, save the rest', async ({ page }) => {
  const projectId = 'prj-partner-import'
  const partners: Record<string, unknown>[] = []
  const sent: Record<string, unknown>[] = []
  const unexpectedApi: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (await answerAuth(route, pathname)) return
    const method = request.method()
    if (method === 'GET' && ['/api/projects', '/api/organizations', '/api/notifications'].includes(pathname)) return ok(route, [])
    if (method === 'GET' && pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (method === 'GET' && pathname === '/api/partners') return ok(route, partners)
    if (method === 'POST' && pathname === '/api/partners/import') {
      const body = request.postDataJSON() as { dryRun: boolean; rows: Record<string, string>[]; skipRows: number[] }
      sent.push(body)
      const rows = body.rows.map((row, index) => body.skipRows.includes(index + 1)
        ? { row: index + 1, partnerCode: row.partnerCode, partnerName: row.partnerName, action: 'skipped', message: null }
        : row.businessNumber === '220-81-62518'
          ? { row: index + 1, partnerCode: row.partnerCode, partnerName: row.partnerName, action: 'error',
            message: 'Business number 220-81-62518 does not pass its check digit; check it against the registration.' }
          : { row: index + 1, partnerCode: row.partnerCode, partnerName: row.partnerName, action: 'create', message: null })
      const errors = rows.filter((row) => row.action === 'error').length
      const created = rows.filter((row) => row.action === 'create').length
      const applied = !body.dryRun && errors === 0
      if (applied) {
        body.rows.forEach((row, index) => {
          if (body.skipRows.includes(index + 1)) return
          partners.push({ partnerId: `p-${index}`, projectId, partnerCode: row.partnerCode, partnerName: row.partnerName,
            customer: row.role === '고객', supplier: row.role === '공급처', businessNumber: row.businessNumber || null,
            representative: null, contactName: null, phone: null, email: null, address: null, paymentTermsDays: null, note: null,
            active: true, version: 0, createdBy: 'demo-owner', createdAt: '2041-09-01T09:00:00Z', updatedBy: null, updatedAt: null })
        })
      }
      return ok(route, { dryRun: body.dryRun, applied, created, updated: 0, unchanged: 0, errors, skipped: body.skipRows.length, rows })
    }
    unexpectedApi.push(`${method} ${pathname}`)
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, data: null,
      message: 'Unexpected mocked API request' }) })
  })

  await mockedLogin(page)
  await page.goto(`/projects/${projectId}/partners`)
  await expect(page.getByText('No partners yet. Add the first one on the right.')).toBeVisible({ timeout: 15_000 })
  await page.getByLabel('Import partners file').setInputFiles({ name: 'partners.csv', mimeType: 'text/csv', buffer: Buffer.from(
    '﻿거래처코드,거래처명,구분,사업자등록번호,업태\r\nC-001,Dairy Co,고객,220-81-62517,제조\r\nS-001,Bottle Works,공급처,,도매\r\n'
    + 'C-002,Melon Mart,고객,220-81-62518,소매\r\n') })

  const check = page.getByLabel('Import check')
  await expect(check).toContainText('partners.csv: 2 to add, 0 to update, 0 unchanged, 1 with problems')
  await expect(check).toContainText('ignored columns: 업태')
  await expect(check.getByRole('row', { name: /line 4/ })).toContainText('does not pass its check digit')
  await expect(page.getByRole('button', { name: 'Save 2 changes' })).toBeDisabled()
  expect(sent[0]).toMatchObject({ projectId, dryRun: true, skipRows: [],
    rows: [{ partnerCode: 'C-001', partnerName: 'Dairy Co', role: '고객', businessNumber: '220-81-62517' },
      { partnerCode: 'S-001', partnerName: 'Bottle Works', role: '공급처', businessNumber: '' },
      { partnerCode: 'C-002', partnerName: 'Melon Mart', role: '고객', businessNumber: '220-81-62518' }] })

  await page.getByRole('button', { name: 'Leave out the 1 lines with problems' }).click()
  await expect(check).toContainText('1 left out')
  await expect(page.getByLabel('Import line 4')).not.toBeChecked()
  await page.getByRole('button', { name: 'Save 2 changes' }).click()
  await expect(page.getByRole('status')).toContainText('Saved: 2 added, 0 updated, 0 unchanged, 1 left out.')
  expect(sent.at(-1)).toMatchObject({ dryRun: false, skipRows: [3] })
  const list = page.getByRole('table', { name: 'Partners' })
  await expect(list.getByRole('row', { name: /Dairy Co/ })).toContainText('220-81-62517')
  await expect(list.getByRole('row', { name: /Bottle Works/ })).toBeVisible()
  await expect(list).not.toContainText('Melon Mart')
  expect(unexpectedApi).toEqual([])
  expect(pageErrors).toEqual([])
})
