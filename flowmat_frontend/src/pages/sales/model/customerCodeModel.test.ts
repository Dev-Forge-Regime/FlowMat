import { describe, expect, it } from 'vitest'
import type { CustomerItemCodeDto } from '../../../entities/sales/api/useCustomerItemCodes'
import { customerItemText } from '../../../shared/lib/customerItem'
import { byCustomerCode, withItem } from './customerCodeModel'

const codes = [{ itemId: 'bread', customerItemCode: 'B-100' }, { itemId: 'cake', customerItemCode: 'C-7' }] as CustomerItemCodeDto[]
const line = (itemId: string, quantity = '', unitPrice = '') => ({ itemId, quantity, unitPrice, note: '' })

describe('customer item codes', () => {
  it('finds an item by the code of the customer, whatever the case, and not by part of it', () => {
    expect(byCustomerCode(codes, ' b-100 ')?.itemId).toBe('bread')
    expect(byCustomerCode(codes, 'B-1')).toBeNull()
    expect(byCustomerCode(codes, ' ')).toBeNull()
  })

  it('fills the first empty line, else adds one', () => {
    expect(withItem([line('bread', '1'), line('')], 'cake').map((one) => one.itemId)).toEqual(['bread', 'cake'])
    expect(withItem([line('', '5')], 'cake').map((one) => one.itemId)).toEqual(['', 'cake'])
  })

  it('shows the code with the name when there is one, and nothing for a line without a code', () => {
    expect(customerItemText({ customerItemCode: 'B-100', customerItemName: 'Loaf' })).toBe('B-100 · Loaf')
    expect(customerItemText({ customerItemCode: 'B-100', customerItemName: null })).toBe('B-100')
    expect(customerItemText({})).toBeNull()
  })
})
