import { describe, expect, it } from 'vitest'
import { receiptText } from './receiptText'

const receipt = { receiptId: 'r', purchaseOrderId: 'po', orderNumber: 'PO-0001', lineNo: 1, itemCode: 'FLOUR', itemName: 'Flour',
  unitCode: 'kg', quantity: 10, unitPrice: 100, supplyAmount: 1000, lotNo: null, receivedOn: '2041-09-02', returnedOnLine: 0,
  replacementOnLine: 0, closedReason: null }

describe('a receipt in one line', () => {
  it('says what went back and what of it is replaced only when there is some', () => {
    expect(receiptText(receipt)).toBe('PO-0001 · FLOUR · 10 kg · 2041-09-02 · 1,000')
    expect(receiptText({ ...receipt, returnedOnLine: 10, replacementOnLine: 10 }))
      .toBe('PO-0001 · FLOUR · 10 kg · 2041-09-02 · 1,000 · 10 kg returned on this line · 10 kg of it to be replaced')
    expect(receiptText({ ...receipt, unitCode: null, supplyAmount: null })).toBe('PO-0001 · FLOUR · 10 · 2041-09-02 · no price on the order')
  })
})
