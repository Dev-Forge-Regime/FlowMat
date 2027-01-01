import { describe, expect, it } from 'vitest'
import type { SalesPriceTierDto } from '../../../entities/sales/api/useSalesPrices'
import { fillListed, listedFor } from './listedPriceModel'

const tier = (minQuantity: number, validFrom: string, validTo: string | null, unitPrice: number): SalesPriceTierDto => ({
  tierId: `${minQuantity}-${validFrom}`, partnerId: 'c', itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', minQuantity,
  validFrom, validTo, unitPrice, note: null, version: 0 })
const base = [{ itemId: 'bread', unitPrice: 1000 }]
const tiers = [tier(10, '2041-01-01', '2041-12-31', 900), tier(100, '2041-03-01', '2041-03-31', 700)]
const price = (quantity: string, date: string) => listedFor(base, tiers, 'bread', quantity, date)?.unitPrice

describe('listed price', () => {
  it('takes the highest quantity that holds on the day, else the price with neither', () => {
    expect([price('9', '2041-03-01'), price('10', '2041-01-01'), price('100', '2041-03-31'), price('100', '2041-04-01'),
      price('100', '2042-01-01'), price('', '2041-03-01')]).toEqual([1000, 900, 700, 900, 1000, 1000])
    expect(listedFor([], [], 'bread', '1', '2041-01-01')).toBeNull()
  })

  it('follows the list where a price came from it and leaves a typed one', () => {
    const line = { itemId: 'bread', quantity: '100', unitPrice: '', note: '' }
    const filled = fillListed([line, { ...line, unitPrice: '5' }], base, tiers, '2041-03-02')!
    expect(filled.map((one) => one.unitPrice)).toEqual(['700', '5'])
    expect(fillListed(filled, base, tiers, '2041-03-02')).toBeNull()
    expect(fillListed([{ ...filled[0], quantity: '10' }], base, tiers, '2041-03-02')![0].unitPrice).toBe('900')
    expect(fillListed([{ ...filled[0], itemId: 'cake' }], base, tiers, '2041-03-02')![0].unitPrice).toBe('')
  })
})
