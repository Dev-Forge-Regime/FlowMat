import { describe, expect, it } from 'vitest'
import type { OrderNeedDto } from '../../../entities/sales/api/useOrderPurchases'
import { buyPayload, suggestedBuys } from './orderPurchaseModel'

const need = (itemId: string, toBuy: number, supplierId: string | null): OrderNeedDto => ({ itemId, itemCode: itemId.toUpperCase(), itemName: itemId,
  unitCode: 'kg', need: 20, fromStock: 0, fromPurchases: 0, toBuy, undatedPurchases: 0, supplierId, supplierName: null, unitPrice: null })
const items = [need('a', 13, 'mill'), need('b', 4, null), need('c', 0, 'mill')]

describe('suggestedBuys', () => {
  it('chooses what is short and has a usual supplier', () => {
    expect(suggestedBuys(items)).toEqual({ a: { chosen: true, quantity: '13', supplierId: 'mill' },
      b: { chosen: false, quantity: '4', supplierId: '' }, c: { chosen: false, quantity: '', supplierId: 'mill' } })
  })
})

describe('buyPayload', () => {
  it('sends the chosen lines as typed', () => {
    const form = suggestedBuys(items)
    expect(buyPayload(items, { ...form, a: { ...form.a, quantity: ' 15.5 ' } }, 2, 'r').input)
      .toEqual({ requestId: 'r', seen: 2, lines: [{ itemId: 'a', supplierId: 'mill', quantity: 15.5 }] })
  })

  it('says what is missing', () => {
    const form = suggestedBuys(items)
    expect(buyPayload(items, { ...form, a: { ...form.a, chosen: false } }, 0, 'r').error).toBe('Choose at least one item to buy.')
    expect(buyPayload(items, { ...form, b: { ...form.b, chosen: true } }, 0, 'r').error).toBe('B: choose the supplier.')
    expect(buyPayload(items, { ...form, c: { ...form.c, chosen: true } }, 0, 'r').error).toContain('C: the quantity is more than 0')
  })
})
