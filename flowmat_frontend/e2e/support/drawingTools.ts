import type { Page } from '@playwright/test'

/** The editor in use: the one on a layout's paper, inside the model's (which stays out of sight), while drawing there. */
const active = (page: Page) => page.locator('.flowmat-drafting').last()

/** A button of the drawing editor's toolbar, on whichever tab it is. */
export const tool = (page: Page, name: string) => active(page).locator('[role="toolbar"]')
  .getByRole('button', { name, exact: true, includeHidden: true })

/** Opens the tab that holds a control, if it is not one of those always shown. */
async function openTabOf(page: Page, control: ReturnType<typeof tool>) {
  const tab = await control.first().evaluate((element) => element.closest('[data-group]')?.getAttribute('data-group'))
  if (tab && tab !== 'common') await active(page).locator(`[role="tab"][data-group="${tab}"]`).click()
}

/** Presses a tool, opening its tab first, as a person does. */
export async function clickTool(page: Page, name: string) {
  await openTabOf(page, tool(page, name))
  await tool(page, name).click()
}

/** A switch or field of the toolbar by its words, its tab opened. */
export async function toolbarField(page: Page, role: 'checkbox' | 'textbox', name: string) {
  const field = active(page).locator('[role="toolbar"]').getByRole(role, { name, includeHidden: true })
  await openTabOf(page, field)
  return field
}
