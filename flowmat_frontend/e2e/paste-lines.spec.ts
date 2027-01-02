import { expect, test, type Page } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'
import { expectAccessible } from './support/accessibility'

test.use({ timezoneId: 'UTC', locale: 'en-US', permissions: ['clipboard-read', 'clipboard-write'] })

// Lines copied from a sheet (made-up items): what each column was taken for is said, what can be read goes on the form with the
// keyboard alone, and what cannot stays with its reason until it is put right or dropped.
const projectId = 'prj-paste'
const item = (itemId: string, itemCode: string, itemStatus = 'active') => ({ itemId, projectId, itemCode, itemName: `${itemId} name`, itemType: 'finished_good',
  resourceCategory: null, resourceType: null, unitId: 'unit_ea', itemStatus, lotManageYn: 'N' })

async function answer(page: Page, sent: { path: string; body: Record<string, unknown> }[]) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request()
    const pathname = mockedPath(request)
    if (await answerAuth(route, pathname)) return
    if (pathname === '/api/notifications/unread-count') return ok(route, { unread: 0 })
    if (pathname === '/api/items') {
      return ok(route, [item('bread', 'BR-1'), item('cake', 'CK-1'), item('old', 'OLD-1', 'inactive'), item('twin1', 'TWIN'), item('twin2', 'TWIN')])
    }
    if (pathname === '/api/partners') return ok(route, [{ partnerId: 'shop', projectId, partnerName: 'Shop', customer: true, supplier: false, active: true, version: 0 }])
    if (pathname === '/api/customer-item-codes') {
      return ok(route, [{ codeId: 'c1', partnerId: 'shop', itemId: 'cake', itemCode: 'CK-1', itemName: 'cake name', customerItemCode: 'S-77', customerItemName: null, version: 0 }])
    }
    if (pathname === '/api/sales-prices') {
      return ok(route, [{ priceId: 'p1', projectId, partnerId: 'shop', itemId: 'cake', itemCode: 'CK-1', itemName: 'cake name', unitPrice: 700, note: null, version: 0 }])
    }
    if (request.method() === 'POST') {
      sent.push({ path: pathname, body: request.postDataJSON() as Record<string, unknown> })
      return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ success: false, data: null, message: 'Kept by the test.' }) })
    }
    return ok(route, [])
  })
  await mockedLogin(page)
}

async function paste(page: Page, rows: string[][]) {
  await page.evaluate((text) => navigator.clipboard.writeText(text), rows.map((row) => row.join('\t')).join('\r\n') + '\r\n')
  await page.keyboard.press('ControlOrMeta+v')
}

test('a quote takes lines from a sheet and the rest is put right, by keyboard', async ({ page }) => {
  const sent: { path: string; body: Record<string, unknown> }[] = []
  await answer(page, sent)
  await page.goto(`/projects/${projectId}/sales`)
  const form = page.getByRole('form', { name: 'New quote' })
  await form.getByRole('combobox', { name: 'Customer', exact: true }).selectOption('shop')
  await form.getByLabel('Order date').fill('2027-01-15')
  await form.getByText('Paste from a sheet').focus()
  await page.keyboard.press('Enter')
  const text = form.getByLabel('Cells copied from a sheet')
  await expect(text).toBeFocused()
  await paste(page, [['품명', '품번', '수량', '단가', '납기'], ['빵', 'br-1', '1,200', '1,500', '2027.1.31'], ['케이크', 'S-77', '3', '', '1/31'],
    ['쌍둥이', 'TWIN', '5', '10', ''], ['옛것', 'OLD-1', '1', '10', ''], ['모름', 'BR-9', '2', '10', '']])
  await expect(text).toBeFocused()
  await expect(form.getByLabel('Column 2: 품번')).toHaveValue('item')
  await expect(form.getByLabel('Column 5: 납기')).toHaveValue('dueDate')
  await expect(form.getByText('Not used: Column 1: 품명')).toBeVisible()
  const read = form.getByRole('table', { name: 'Rows that were read' })
  await expect(read.getByRole('row', { name: /BR-1/ })).toContainText('1,200')
  await expect(read.getByRole('row', { name: /CK-1/ })).toContainText('2027-01-31')
  await expect(form.getByRole('group', { name: 'Row 5' })).toContainText('is switched off')
  await expectAccessible(page)
  await page.setViewportSize({ width: 390, height: 844 })
  // Letters up to 2 px wider, as other machines' fonts are.
  await page.addStyleTag({ content: '* { letter-spacing: 2px !important }' })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1280, height: 800 })

  await form.getByRole('button', { name: 'Put 2 lines on the form' }).focus()
  await page.keyboard.press('Enter')
  // The blank line went, the rest is there, and the blank price follows the customer's list.
  await expect(form.getByLabel('Line 1 quantity')).toHaveValue('1200')
  await expect(form.getByLabel('Line 1 unit price')).toHaveValue('1500')
  await expect(form.getByLabel('Line 1 due date')).toHaveValue('2027-01-31')
  await expect(form.getByLabel('Line 2 item')).toHaveValue('cake')
  await expect(form.getByLabel('Line 2 unit price')).toHaveValue('700')
  await expect(form.getByLabel('Line 3 item')).toHaveCount(0)

  // The first row left has the focus: its code is two items', and the one chosen can go on the form.
  await expect(form.getByRole('group', { name: 'Row 4' }).getByLabel('Which item')).toBeFocused()
  await form.getByRole('group', { name: 'Row 4' }).getByLabel('Which item').selectOption('twin2')
  await expect(form.getByRole('group', { name: 'Row 5' }).getByLabel('Item code')).toBeFocused()
  await form.getByRole('button', { name: 'Drop row 5' }).focus()
  await page.keyboard.press('Enter')
  const wrong = form.getByRole('group', { name: 'Row 6' }).getByLabel('Item code')
  await expect(wrong).toBeFocused()
  await wrong.fill('BR-1')
  await page.keyboard.press('Enter')
  // Enter took the code and did not save the quote.
  await expect(form.getByRole('button', { name: 'Put 2 lines on the form' })).toBeFocused()
  expect(sent).toEqual([])
  await page.keyboard.press('Enter')
  await expect(form.getByLabel('Line 3 quantity')).toBeFocused()

  // Among the lines: down and up the same field, a new line below, and none of it loses the focus.
  await page.keyboard.press('ControlOrMeta+ArrowDown')
  await expect(form.getByLabel('Line 4 quantity')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+ArrowUp')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(form.getByLabel('Line 4 item')).toBeFocused()
  await expect(form.getByLabel('Line 5 item')).toHaveValue('bread')
  await form.getByRole('button', { name: 'Remove line 4' }).focus()
  await page.keyboard.press('Enter')
  await expect(form.getByLabel('Line 4 item')).toBeFocused()
  // Pasting into one field is what it always was.
  await form.getByLabel('Line 4 quantity').focus()
  await page.keyboard.press('ControlOrMeta+a')
  await paste(page, [['42']])
  await expect(form.getByLabel('Line 4 quantity')).toHaveValue(/^42\s*$/)

  await form.getByRole('button', { name: 'Add quote' }).click()
  await expect.poll(() => sent.length).toBe(1)
  expect((sent[0].body.lines as Record<string, unknown>[]).map((line) => [line.itemId, line.quantity, line.unitPrice, line.dueDate])).toEqual([
    ['bread', 1200, 1500, '2027-01-31'], ['cake', 3, 700, '2027-01-31'], ['twin2', 5, 10, undefined], ['bread', 42, 10, undefined]])
})

test('a purchase order asks which column is the quantity and takes an item once', async ({ page }) => {
  const sent: { path: string; body: Record<string, unknown> }[] = []
  await answer(page, sent)
  await page.goto(`/projects/${projectId}/inventory?tab=purchasing`)
  const form = page.getByRole('form', { name: 'New purchase order' })
  await form.getByLabel('Supplier').fill('Mill Co')
  await form.getByText('Paste from a sheet').click()
  await paste(page, [['BR-1', '20', '1,500', '2027-02-10'], ['CK-1', '5', '700', ''], ['BR-1', '1', '1,500', '']])
  await expect(form.getByText('Say which column is: Quantity.')).toBeVisible()
  await expect(form.getByRole('button', { name: /lines on the form/ })).toHaveCount(0)
  await form.getByLabel('Column 2: 20').selectOption('quantity')
  await expect(form.getByText('Not used: Column 3: 1,500')).toBeVisible()
  await form.getByLabel('Column 3: 1,500').selectOption('unitPrice')
  await expect(form.getByRole('group', { name: 'Row 3' })).toContainText('on another line already')
  await form.getByRole('button', { name: 'Put 2 lines on the form' }).click()
  await form.getByRole('button', { name: 'Drop row 3' }).click()
  await expect(form.getByLabel('Cells copied from a sheet')).toBeFocused()
  await form.getByRole('button', { name: 'Save as draft' }).click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0].body.lines).toEqual([{ itemId: 'bread', quantity: 20, expectedDate: '2027-02-10', note: null, unitPrice: 1500 },
    { itemId: 'cake', quantity: 5, expectedDate: null, note: null, unitPrice: 700 }])
})
