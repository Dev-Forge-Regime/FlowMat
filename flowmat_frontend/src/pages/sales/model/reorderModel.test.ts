import { describe, expect, it } from 'vitest'
import type { SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { firstGoneLine, goneItems, pastPricesOf, reorderForm } from './reorderModel'

const line = (itemId: string, quantity: number, note: string | null = null) =>
  ({ itemId, itemCode: itemId.toUpperCase(), itemName: itemId, quantity, unitPrice: 900, note })
const order = { salesOrderId: 'so-1', partnerId: 'bakery', customerReference: 'PO-7', orderDate: '2041-01-02', dueDate: '2041-01-09',
  note: 'gate 2', lines: [line('bread', 10, 'sliced'), line('cake', 2.5), line('pie', 1)] } as unknown as SalesOrderDto

describe('reorderForm', () => {
  it('copies the customer, items and quantities and leaves what belonged to the earlier order', () => {
    expect(reorderForm(order, '2041-03-01', [{ partnerId: 'bakery' }])).toEqual({ partnerId: 'bakery', customerReference: '',
      orderDate: '2041-03-01', dueDate: '', note: '', lines: [
        { itemId: 'bread', quantity: '10', unitPrice: '', note: 'sliced' }, { itemId: 'cake', quantity: '2.5', unitPrice: '', note: '' },
        { itemId: 'pie', quantity: '1', unitPrice: '', note: '' }] })
  })

  it('asks for a customer when the earlier one is switched off, and not before the customers are read', () => {
    expect(reorderForm(order, '2041-03-01', []).partnerId).toBe('')
    expect(reorderForm(order, '2041-03-01', null).partnerId).toBe('bakery')
  })
})

describe('goneItems', () => {
  it('tells a deleted item from one no longer sold, and nothing before the items are read', () => {
    const gone = goneItems(order, [{ itemId: 'bread', itemStatus: 'active' }, { itemId: 'cake', itemStatus: 'discontinued' }])
    expect([...gone]).toEqual([['cake', { itemCode: 'CAKE', itemName: 'cake', how: 'stopped' }],
      ['pie', { itemCode: 'PIE', itemName: 'pie', how: 'deleted' }]])
    expect(goneItems(order, undefined).size).toBe(0)
    expect(goneItems(null, []).size).toBe(0)
    const { lines } = reorderForm(order, '2041-03-01', null)
    expect(firstGoneLine(lines, gone)).toBe(2)
    expect(firstGoneLine(lines.slice(0, 1), gone)).toBeNull()
  })
})

describe('pastPricesOf', () => {
  it('keeps the order the server gave, for the one item', () => {
    const past = (itemId: string, orderNumber: string) => ({ itemId, salesOrderId: orderNumber, orderNumber, orderDate: '2041-01-02',
      quantity: 1, unitCode: 'ea', unitPrice: 900 })
    const all = [past('bread', 'SO-0003'), past('bread', 'SO-0001'), past('cake', 'SO-0002')]
    expect(pastPricesOf(all, 'bread').map((one) => one.orderNumber)).toEqual(['SO-0003', 'SO-0001'])
    expect(pastPricesOf(all, '')).toEqual([])
  })
})
