import { describe, expect, it } from 'vitest'
import type { SupplierCreditDto } from '../../../entities/billing/api/usePurchases'
import { fullCredits, offsetPayload } from './offsetModel'

const credit = (returnId: string, left: number): SupplierCreditDto => ({ returnId, purchaseOrderId: 'po', orderNumber: `PO-${returnId}`,
  itemId: 'flour', lotNo: null, returnedQuantity: 4, creditNote: null, creditedAt: '2041-09-01T00:00:00Z', creditAmount: 4000,
  usedAmount: 4000 - left, leftAmount: left })

describe('offsetModel', () => {
  it('starts with what is left of each credit and sends their sum as the offset', () => {
    const credits = [credit('a', 4000), credit('b', 0), credit('c', 1500)]
    const uses = fullCredits(credits)
    expect(uses).toEqual({ a: '4000', c: '1500' })
    expect(offsetPayload('mill', '2041-09-02', credits, { ...uses, c: '1,000' }, 'r')).toEqual({ error: null, input: {
      partnerId: 'mill', paidOn: '2041-09-02', amount: 5000, method: 'offset', reference: null, note: null, allocations: null,
      requestId: 'r', credits: [{ returnId: 'a', amount: 4000 }, { returnId: 'c', amount: 1000 }] } })
  })

  it('refuses more than is left, part won, and nothing chosen', () => {
    const credits = [credit('a', 4000)]
    expect(offsetPayload('mill', '2041-09-02', credits, { a: '4001' }, 'r').error).toBe('Only 4,000 is left of the credit on PO-a.')
    expect(offsetPayload('mill', '2041-09-02', credits, { a: '10.5' }, 'r').error).toBe('The credit on PO-a is used in whole won, more than 0.')
    expect(offsetPayload('mill', '2041-09-02', credits, {}, 'r').error).toBe('Choose the credits to use.')
  })
})
