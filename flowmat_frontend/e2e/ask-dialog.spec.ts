import { expect, test } from '@playwright/test'
import { onceAsk } from './support/ask'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

// The app's own question: the keyboard stays inside it, Escape refuses, and the keyboard goes back to what opened it.

const item = { itemId: 'i1', projectId: 'prj-e2e', itemCode: 'RM-001', itemName: 'Flour', itemType: 'material',
  resourceCategory: 'material', unitId: 'unit_kg', itemStatus: 'active', lotManageYn: 'N' }

test('deleting asks in the app, names the action and refuses on Escape or a stray Enter', async ({ page }) => {
  let deletes = 0
  const native: string[] = []
  page.on('dialog', (dialog) => { native.push(dialog.message()); void dialog.dismiss() })
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (await answerAuth(route, pathname)) return
    if (route.request().method() === 'DELETE') { deletes += 1; return ok(route, null) }
    if (pathname === '/api/items') return ok(route, [item])
    return ok(route, [])
  })
  await mockedLogin(page)
  await page.evaluate(() => {
    history.pushState({}, '', '/projects/prj-e2e/inventory')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  const more = page.getByRole('button', { name: 'More actions for RM-001' })
  const ask = page.getByRole('dialog', { name: 'Delete this item?' })
  const openAsk = async () => {
    await more.click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(ask).toBeVisible()
  }

  await openAsk()
  // The keyboard starts on the way back, and Tab keeps it inside.
  await expect(ask.getByRole('button', { name: 'Go back' })).toBeFocused()
  for (let press = 0; press < 6; press += 1) {
    await page.keyboard.press('Tab')
    expect(await ask.evaluate((element) => element.contains(document.activeElement) || document.activeElement === document.body))
      .toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(ask).toHaveCount(0)
  await expect(more).toBeFocused()

  await openAsk()
  await page.keyboard.press('Enter')
  await expect(ask).toHaveCount(0)
  expect(deletes).toBe(0)

  await openAsk()
  await ask.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(() => deletes).toBe(1)
  expect(native).toEqual([])
})

test('the helper answers a browser question too, and an unanswered one is refused', async ({ page }) => {
  await onceAsk(page, (asked) => asked.accept('Recount first'))
  expect(await page.evaluate(() => window.prompt('Why?'))).toBe('Recount first')
  expect(await page.evaluate(() => window.confirm('Again?'))).toBe(false)
})
