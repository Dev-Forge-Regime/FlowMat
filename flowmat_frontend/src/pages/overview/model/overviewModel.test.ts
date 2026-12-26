import { describe, expect, it } from 'vitest'
import type { SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import type { ItemDto } from '../../../shared/types/api'
import {
  chartReach,
  dayOr, forPartner, lastMonths, monthEnd, monthRows, monthStart, orderMargins, owedTotals, partnerChoices,
} from './overviewModel'

describe('overviewModel', () => {
  it('counts months back over a year end', () => {
    expect(lastMonths('2026-02-14', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })

  it('puts what the server added up on the months of the chart, none as 0', () => {
    const sales = { supplyAmount: 1700, months: [{ month: '2026-10', supplyAmount: 700 }, { month: '2026-11', supplyAmount: 1000 }] }
    const purchases = { supplyAmount: 300, months: [{ month: '2026-11', supplyAmount: 300 }] }
    expect(monthRows(['2026-10', '2026-11'], sales, purchases)).toEqual([
      { month: '2026-10', sales: 700, purchases: 0 }, { month: '2026-11', sales: 1000, purchases: 300 }])
    expect(monthRows(['2026-10'], undefined, undefined)).toEqual([{ month: '2026-10', sales: 0, purchases: 0 }])
    expect([monthEnd('2026-02'), monthEnd('2028-02'), monthEnd('2026-12')]).toEqual(['2026-02-28', '2028-02-29', '2026-12-31'])
    expect(forPartner([{ partnerId: 'p1' }, { partnerId: 'p2' }], '')).toHaveLength(2)
    expect(forPartner([{ partnerId: 'p1' }, { partnerId: 'p2' }], 'p2')).toEqual([{ partnerId: 'p2' }])
  })

  it('shows a margin at standard cost only when every item has a cost', () => {
    const order = (salesOrderId: string, orderNumber: string, itemId: string) => ({ salesOrderId, orderNumber, status: 'confirmed',
      partnerName: 'Bakery', shipping: 'partial', lines: [{ itemId, quantity: 10, unitPrice: 300, lineValue: 3000, shippedQuantity: 4 }] })
    const orders = [order('a', 'SO-0001', 'bread'), order('b', 'SO-0002', 'cake')] as unknown as SalesOrderDto[]
    const items = [{ itemId: 'bread', unitCost: 200 }, { itemId: 'cake', unitCost: null }] as ItemDto[]
    expect(orderMargins(orders, items)).toEqual([
      { salesOrderId: 'b', orderNumber: 'SO-0002', partnerName: 'Bakery', revenue: 3000, cost: null, margin: null, rate: null },
      { salesOrderId: 'a', orderNumber: 'SO-0001', partnerName: 'Bakery', revenue: 3000, cost: 2000, margin: 1000, rate: 1000 / 3000 }])
    // The newest number first, past four digits too.
    const many = [order('c', 'SO-9999', 'bread'), order('d', 'SO-10000', 'bread')] as unknown as SalesOrderDto[]
    expect(orderMargins(many, items, 1).map((one) => one.orderNumber)).toEqual(['SO-10000'])
  })

  it('splits what is owed into past due and counts late work orders', () => {
    expect(owedTotals([{ balance: 1300, days1To30: 300, days31To60: 0, days61To90: 0, over90: 100 } as never,
      { balance: 0, days1To30: 0, days31To60: 0, days61To90: 0, over90: 0 } as never])).toEqual({ balance: 1300, overdue: 400, partners: 1 })
  })

  it('offers each partner once, marked customer, supplier or both, and reads the period from the address', () => {
    expect(partnerChoices([{ partnerId: 'p2', partnerName: 'Mill' }, { partnerId: 'p1', partnerName: 'Bakery' }],
      [{ partnerId: 'p2', partnerName: 'Mill' }, { partnerId: '', partnerName: 'Nobody' }])).toEqual([
      { partnerId: 'p1', partnerName: 'Bakery', customer: true, supplier: false },
      { partnerId: 'p2', partnerName: 'Mill', customer: true, supplier: true }])
    expect(monthStart('2026-12-17')).toBe('2026-12-01')
    expect(dayOr('2026-02-03', 'x')).toBe('2026-02-03')
    expect(dayOr('yesterday', '2026-12-17')).toBe('2026-12-17')
    expect(dayOr(null, '2026-12-17')).toBe('2026-12-17')
  })
})

describe('the monthly chart reach', () => {
  const month = (sales: number, purchases: number) => ({ month: '2041-09', sales, purchases })

  it('reaches below 0 only when a month is below it', () => {
    expect(chartReach([month(0, 0)])).toEqual({ above: 1, below: 0 })
    expect(chartReach([month(3200, 100)])).toEqual({ above: 4000, below: 0 })
    expect(chartReach([month(3200, -150)])).toEqual({ above: 4000, below: 200 })
    expect(chartReach([month(-150, 0)])).toEqual({ above: 0, below: 200 })
  })
})
