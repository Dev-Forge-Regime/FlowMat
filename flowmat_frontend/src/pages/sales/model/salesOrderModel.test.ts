import { describe, expect, it } from 'vitest'
import { emptySalesOrderForm, formTotal, lineValue, localToday, salesOrderPayload } from './salesOrderModel'

describe('salesOrderPayload', () => {
  it('sends the typed lines as numbers, leaves empty rows out and adds the value up', () => {
    const form = { ...emptySalesOrderForm('2041-09-01'), partnerId: 'bakery', dueDate: '2041-09-15', customerReference: ' PO-7 ',
      lines: [{ itemId: 'bread', quantity: '10', unitPrice: '1500.5', note: '' }, { itemId: '', quantity: '', unitPrice: '', note: '' },
        { itemId: 'cake', quantity: '2.5', unitPrice: '0', note: ' boxed ' }] }
    const { input, error } = salesOrderPayload(form)
    expect(error).toBeNull()
    expect(input).toEqual({ partnerId: 'bakery', customerReference: 'PO-7', orderDate: '2041-09-01', dueDate: '2041-09-15', note: null,
      lines: [{ itemId: 'bread', quantity: 10, unitPrice: 1500.5, note: null }, { itemId: 'cake', quantity: 2.5, unitPrice: 0, note: 'boxed' }] })
    expect(formTotal(form)).toBe(15005)
    expect(lineValue({ itemId: 'x', quantity: '3', unitPrice: '' , note: '' })).toBeNull()
  })

  it('refuses a missing customer, a due date before the order, nothing of an item and five decimals', () => {
    const base = { ...emptySalesOrderForm('2041-09-01'), partnerId: 'bakery' }
    expect(salesOrderPayload({ ...base, partnerId: '' }).error).toBe('Choose the customer.')
    expect(salesOrderPayload({ ...base, dueDate: '2041-08-31', lines: [{ itemId: 'a', quantity: '1', unitPrice: '1', note: '' }] }).error)
      .toBe('The due date cannot be before the order date.')
    expect(salesOrderPayload({ ...base, lines: [{ itemId: 'a', quantity: '0', unitPrice: '1', note: '' }] }).error)
      .toBe('Line 1: the quantity is more than 0, with at most four decimals.')
    expect(salesOrderPayload({ ...base, lines: [{ itemId: 'a', quantity: '1', unitPrice: '1.00001', note: '' }] }).error)
      .toBe('Line 1: the unit price is 0 or more, with at most four decimals.')
    expect(salesOrderPayload(base).error).toBe('Add at least one line.')
    expect(localToday(new Date(2041, 0, 5))).toBe('2041-01-05')
  })
})

describe('planning from an order line', () => {
  it('counts what is left to make and whether the plan ends after the due date', async () => {
    const { endsLate, leftToMake } = await import('./salesOrderModel')
    expect(leftToMake({ quantity: 8, shippedQuantity: 2, workOrders: [{ status: 'draft', targetQuantity: 3 },
      { status: 'cancelled', targetQuantity: 5 }] })).toBe(3)
    expect(leftToMake({ quantity: 8, shippedQuantity: 0, workOrders: [{ status: 'draft', targetQuantity: 10 }] })).toBe(0)
    expect(endsLate('2041-09-21T09:00:00', '2041-09-20')).toBe(true)
    expect(endsLate('2041-09-20T09:00:00', '2041-09-20')).toBe(false)
    expect(endsLate(null, '2041-09-20')).toBe(false)
  })
})
