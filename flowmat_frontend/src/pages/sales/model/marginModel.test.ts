import { describe, expect, it } from 'vitest'
import type { SalesMarginDto } from '../../../entities/sales/api/useSalesMargins'
import { marginRate, marginTotals, monthStart } from './marginModel'

const order = (revenue: number, cost: number, complete: boolean): SalesMarginDto => ({ salesOrderId: String(revenue), orderNumber: 'SO',
  partnerName: 'Bakery', status: 'confirmed', revenue, cost, margin: complete ? revenue - cost : null, costComplete: complete, lines: [] })

describe('margin model (ADR-077)', () => {
  it('adds orders up and rates the margin', () => {
    expect(marginTotals([order(5000, 2100, true), order(4000, 1800, true)])).toEqual({ revenue: 9000, cost: 3900, margin: 5100 })
    expect(marginRate(5000, 2900)).toBe(58)
    expect(monthStart('2041-09-17')).toBe('2041-09-01')
  })

  it('leaves the margin out while some cost is unknown', () => {
    expect(marginTotals([order(5000, 2100, true), order(4000, 0, false)]).margin).toBeNull()
    expect(marginRate(0, 0)).toBeNull()
    expect(marginRate(4000, null)).toBeNull()
  })
})
