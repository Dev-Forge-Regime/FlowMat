import { describe, expect, it } from 'vitest'
import type { TradeStatusDto } from '../../../entities/billing/api/useTradeStatus'
import { changeText, tradeStatusCsv } from './tradeStatusModel'

const status: TradeStatusDto = { from: '2041-03-01', to: '2041-03-31', earlierFrom: '2041-02-01', earlierTo: '2041-02-28', supplyAmount: 9000,
  earlierSupplyAmount: 10000, rows: [{ partnerId: 'p', partnerName: '=Bakery', itemId: 'i', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
    quantity: 9, supplyAmount: 9000, earlierQuantity: 10, earlierSupplyAmount: 10000 }] }

describe('changeText', () => {
  it('says how much more or less, and nothing when there is nothing to compare with', () => {
    expect(changeText(9000, 10000)).toBe('-10.0%')
    expect(changeText(11255, 10000)).toBe('+12.6%')
    expect(changeText(10000, 10000)).toBe('0.0%')
    expect(changeText(5, 0)).toBeNull()
    expect(changeText(5, -100)).toBeNull()
  })
})

describe('tradeStatusCsv', () => {
  it('has the columns of the grouping, keeps a formula as text and ends with the totals', () => {
    const both = tradeStatusCsv(status, 'sales', 'partner_item').split('\r\n')
    expect(both[0]).toBe('\uFEFFSales,2041-03-01 ~ 2041-03-31')
    expect(both[3]).toBe('Customer,Item code,Item,Unit,Quantity,Earlier quantity,Supply amount,Earlier supply amount')
    expect(both[4]).toContain('BREAD,Bread,ea,9,10,9000,10000')
    expect(both[4]).not.toMatch(/^=/)
    expect(both[5]).toBe('Total,,,,,,9000,10000')
    const partners = tradeStatusCsv(status, 'purchase', 'partner').split('\r\n')
    expect(partners[3]).toBe('Supplier,Supply amount,Earlier supply amount')
    expect(partners[5]).toBe('Total,9000,10000')
    expect(tradeStatusCsv(status, 'sales', 'item').split('\r\n')[5]).toBe('Total,,,,,9000,10000')
  })
})
