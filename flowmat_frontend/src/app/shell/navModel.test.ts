import { describe, expect, it } from 'vitest'
import { navGroups, pathInProject } from './navModel'

const edition = (erp: boolean, flow: boolean) => ({ projectId: 'p', erp, mes: true, flow, version: 1, updatedBy: null, updatedAt: null })
const labels = (groups: ReturnType<typeof navGroups>) => groups.flatMap((group) => group.items.map((item) => item.label))

describe('the main menu', () => {
  it('has only the screens that need no project when there is none', () => {
    expect(labels(navGroups('', undefined, false))).toEqual(['Start page', 'Organizations'])
  })

  it('leaves module screens out until the edition is known', () => {
    expect(labels(navGroups('p', undefined, false))).toEqual(
      ['Start page', 'Overview', 'Inventory', 'Bring in your data', 'Settings', 'Organizations'])
  })

  it('shows every screen for a server without editions', () => {
    expect(labels(navGroups('p', undefined, true))).toContain('Sales')
    expect(labels(navGroups('p', undefined, true))).toContain('Runs')
  })

  it('drops a group whose module the project has off', () => {
    expect(navGroups('p', edition(false, true), true).map((group) => group.label)).toEqual(
      [null, 'Buying and stock', 'Production', 'Project'])
    expect(labels(navGroups('p', edition(true, false), true))).not.toContain('Runs')
  })
})

describe('choosing another project', () => {
  it('keeps the screen and drops the ids of the old project', () => {
    expect(pathInProject('/projects/a/inventory', 'b')).toBe('/projects/b/inventory')
    expect(pathInProject('/projects/a/runs/run-1', 'b')).toBe('/projects/b/runs')
    expect(pathInProject('/projects/a/billing/receivables', 'b')).toBe('/projects/b/billing/receivables')
    expect(pathInProject('/projects/a/billing', 'b')).toBe('/projects/b/billing')
    expect(pathInProject('/projects/a/workflows/w', 'b')).toBe('/')
  })

  it('stays on a screen that belongs to no project', () => {
    expect(pathInProject('/organizations', 'b')).toBeNull()
  })
})
