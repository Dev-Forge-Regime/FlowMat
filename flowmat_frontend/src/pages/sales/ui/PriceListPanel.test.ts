import { describe, expect, it } from 'vitest'
import { listedPrice } from '../model/salesOrderModel'
import { typedPrice } from './PriceListPanel'

describe('customer prices (ADR-072)', () => {
  it('reads a typed price as an order line price: 0 or more, commas allowed, at most four decimals', () => {
    expect(typedPrice('1,200')).toBe(1200)
    expect(typedPrice('0')).toBe(0)
    expect(typedPrice('900.5')).toBe(900.5)
    expect(typedPrice('12.34567')).toBeNull()
    expect(typedPrice('-1')).toBeNull()
    expect(typedPrice('')).toBeNull()
  })

  it('finds the customer price of an item, and nothing for an item it has none for', () => {
    const prices = [{ itemId: 'bread', unitPrice: 900 }]
    expect(listedPrice(prices, 'bread')).toBe('900')
    expect(listedPrice(prices, 'cake')).toBeNull()
  })
})
