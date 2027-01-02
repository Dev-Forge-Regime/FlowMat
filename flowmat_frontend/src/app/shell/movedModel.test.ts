import { describe, expect, it } from 'vitest'
import { erpMoveOn } from './movedModel'

const erp = { product: 'erp' as const, movedAt: '2027-01-02T03:04:05Z', url: null }
const crm = { product: 'crm' as const, movedAt: '2027-01-02T03:04:05Z', url: null }

describe('erpMoveOn', () => {
  it('tells on every ERP screen of a project whose ERP moved, and nowhere else', () => {
    for (const screen of ['inventory', 'partners', 'sales', 'billing', 'billing/payables', 'start', 'overview']) {
      expect(erpMoveOn(`/projects/p/${screen}`, { moves: [crm, erp] }), screen).toBe(erp)
    }
    for (const path of ['/', '/projects/p/runs', '/projects/p/crm', '/projects/p/settings', '/projects/p/workflows/w', '/organizations']) {
      expect(erpMoveOn(path, { moves: [erp] }), path).toBeUndefined()
    }
  })

  it('tells nothing while the ERP is here, the edition is unknown, or only another product moved', () => {
    expect(erpMoveOn('/projects/p/sales', { moves: [] })).toBeUndefined()
    expect(erpMoveOn('/projects/p/sales', { moves: [crm] })).toBeUndefined()
    expect(erpMoveOn('/projects/p/sales', {})).toBeUndefined()
    expect(erpMoveOn('/projects/p/sales', undefined)).toBeUndefined()
  })
})
