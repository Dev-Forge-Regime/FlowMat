import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/**
 * None of the WCAG 2.1 A and AA problems axe finds, in either theme, no skipped heading level and no table header
 * without a name. The page is left in the theme it was in.
 */
export async function expectAccessible(page: Page) {
  const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  for (const theme of ['light', 'dark']) {
    await page.evaluate((name) => document.documentElement.setAttribute('data-theme', name), theme)
    // Colours that fade between themes are read once they have arrived.
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running').length)).toBe(0)
    const builder = () => new AxeBuilder({ page })
    const found = [
      ...(await builder().withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations,
      ...(await builder().withRules(['heading-order', 'empty-table-header']).analyze()).violations,
    ]
    expect(found.map((one) => `${one.id}: ${one.nodes.map((node) => node.target).join(' ')}`), `${theme} ${page.url()}`).toEqual([])
  }
  await page.evaluate((name) => name === null ? document.documentElement.removeAttribute('data-theme')
    : document.documentElement.setAttribute('data-theme', name), before)
}
