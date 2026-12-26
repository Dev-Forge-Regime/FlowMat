import { expect, test } from '@playwright/test'
import { mockedPath } from './support/documentLists'
import { answerAuth, mockedLogin, ok } from './support/mockApi'

/**
 * The search box stays, with what is typed and the caret in it, while the list without a search has not been read yet (it is dropped
 * from memory after a while, so clearing a search can read it anew). Only a project with nothing to find has none.
 */
const projectId = 'prj-search-stays'
const lists = [
  { tab: 'lots', path: '/api/lots/search', box: 'Search LOTs', none: 'No LOTs yet.',
    row: { lotId: 'l1', projectId, itemId: 'milk', lotNo: 'L001', lotStatus: 'available', expiryDate: null, quantityOnHand: 0, quantityReserved: 0 } },
  { tab: 'stock', path: '/api/inventories/search', box: 'Search stock', none: 'No stock records yet.',
    row: { inventoryId: 's1', projectId, itemId: 'milk', location: 'L001', lotId: null, quantity: 1, reservedQuantity: 0, availableQuantity: 1,
      inventoryStatus: 'available', stockLevel: 'ok', version: 1 } },
]

for (const list of lists) {
  for (const filled of [true, false]) {
    test(`${list.tab}: the search box ${filled ? 'stays while the list is read' : 'goes when there is nothing to find'}`, async ({ page }) => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => { release = resolve })
      await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
        const request = route.request()
        const pathname = mockedPath(request)
        if (await answerAuth(route, pathname)) return
        const asked = new URL(request.url())
        if (asked.pathname === list.path && !asked.searchParams.get('q')) await gate
        if (pathname === '/api/items') return ok(route, [{ itemId: 'milk', projectId, itemCode: 'MILK', itemName: 'Milk', itemType: 'material',
          resourceCategory: 'material', unitId: 'kg', itemStatus: 'active', lotManageYn: 'Y', unitCost: null }])
        if (pathname === '/api/material-requirements') return ok(route, { projectId, orders: 0, lines: [], problems: [] })
        if (asked.pathname === list.path) return ok(route, filled ? [list.row] : [])
        return ok(route, [])
      })
      await mockedLogin(page)
      await page.goto(`/projects/${projectId}/inventory?tab=${list.tab}`)
      const box = page.getByLabel(list.box, { exact: true })
      await box.pressSequentially('L001')
      if (filled) await expect(page.getByRole('cell', { name: 'L001', exact: true })).toBeVisible()
      const cleared = page.waitForTimeout(600)
      await box.press('ControlOrMeta+a')
      await box.press('Delete')
      await cleared
      await expect(box).toBeFocused()
      if (filled) {
        await box.pressSequentially('L0')
        await expect(box).toHaveValue('L0')
        release()
        await expect(page.getByRole('cell', { name: 'L001', exact: true })).toBeVisible()
      } else {
        release()
        await expect(page.getByText(list.none)).toBeVisible()
        await expect(box).toHaveCount(0)
      }
    })
  }
}
