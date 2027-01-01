import { describe, expect, it } from 'vitest'
import { costPayload, emptyCostForm } from './purchaseCostModel'

describe('costPayload', () => {
  const form = { ...emptyCostForm('2041-09-10', ['r1', 'r2']), vendorName: ' Haulier ', amount: '60,000' }

  it('sends what was typed, over every receipt to begin with', () => {
    expect(costPayload('p', form, 'one').input).toEqual({ projectId: 'p', requestId: 'one', kind: 'freight', vendorName: 'Haulier',
      incurredOn: '2041-09-10', amount: 60000, basis: 'value', note: null, receiptIds: ['r1', 'r2'] })
  })

  it('says what is missing', () => {
    expect(costPayload('p', { ...form, vendorName: ' ' }, 'one').error).toBe('Say who charges it.')
    expect(costPayload('p', { ...form, incurredOn: '' }, 'one').error).toBe('Give the date of the cost.')
    for (const amount of ['', '0', '1.5', '-3', 'ten']) {
      expect(costPayload('p', { ...form, amount }, 'one').error).toBe('The cost is whole won, more than 0.')
    }
    expect(costPayload('p', { ...form, receiptIds: [] }, 'one').error).toBe('Choose at least one receipt.')
  })
})
