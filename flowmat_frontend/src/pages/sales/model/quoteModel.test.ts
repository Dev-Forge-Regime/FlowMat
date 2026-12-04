import { describe, expect, it } from 'vitest'
import type { SalesOrderLineDto } from '../../../entities/sales/api/useSalesOrders'
import { quoteAmounts, validUntil } from './quoteModel'

const line = (lineId: string, quantity: number, unitPrice: number) => ({ lineId, quantity, unitPrice }) as SalesOrderLineDto

describe('quoteModel', () => {
  it('works out the amounts the way the invoice will', () => {
    // 3 × 333.5 = 1000.5 rounds up; 2.5 × 1.3 = 3.25 rounds down; tax is 10% of 1004 cut to 100.
    expect(quoteAmounts({ lines: [line('a', 3, 333.5), line('b', 2.5, 1.3)] }, 'taxable'))
      .toEqual({ lines: { a: 1001, b: 3 }, supply: 1004, tax: 100, total: 1104 })
    expect(quoteAmounts({ lines: [line('a', 3, 333.5)] }, 'exempt')).toEqual({ lines: { a: 1001 }, supply: 1001, tax: 0, total: 1001 })
  })

  it('counts the days a quote is good for across a month end', () => {
    expect(validUntil('2041-01-31', 30)).toBe('2041-03-02')
  })
})
