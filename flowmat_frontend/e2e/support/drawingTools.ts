import type { Page } from '@playwright/test'

/** A button of the drawing editor's toolbar, on whichever tab it is. */
export const tool = (page: Page, name: string) => page.locator('.flowmat-drafting [role="toolbar"]')
  .getByRole('button', { name, exact: true, includeHidden: true })

/** Opens the tab that holds a control, if it is not one of those always shown. */
async function openTabOf(page: Page, control: ReturnType<typeof tool>) {
  const tab = await control.first().evaluate((element) => element.closest('[data-group]')?.getAttribute('data-group'))
  if (tab && tab !== 'common') await page.locator(`.flowmat-drafting [role="tab"][data-group="${tab}"]`).click()
}

/** Presses a tool, opening its tab first, as a person does. */
export async function clickTool(page: Page, name: string) {
  await openTabOf(page, tool(page, name))
  await tool(page, name).click()
}

/** A switch or field of the toolbar by its words, its tab opened. */
export async function toolbarField(page: Page, role: 'checkbox' | 'textbox', name: string) {
  const field = page.locator('.flowmat-drafting [role="toolbar"]').getByRole(role, { name, includeHidden: true })
  await openTabOf(page, field)
  return field
}
