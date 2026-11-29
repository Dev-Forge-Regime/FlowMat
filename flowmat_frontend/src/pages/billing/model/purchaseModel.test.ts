import { describe, expect, it } from 'vitest'
import type { PurchaseCandidateDto } from '../../../entities/billing/api/usePurchases'
import { purchasePayload, purchaseTotals, type PurchaseForm } from './purchaseModel'

const receipt = (receiptId: string, supplyAmount: number | null) =>
  ({ receiptId, supplyAmount, orderNumber: 'PO-0001', lineNo: 1 }) as PurchaseCandidateDto

const form: PurchaseForm = { partnerId: 'mill', receiptIds: ['r1', 'r2'], issueDate: '2026-12-01', taxType: 'taxable',
  supplierInvoiceNumber: ' T-1 ', supplierTotal: '', note: '' }

describe('purchaseModel', () => {
  it('works the chosen receipts out in whole won and checks the supplier\'s total', () => {
    const candidates = [receipt('r1', 4938), receipt('r2', 7407), receipt('r3', null)]
    expect(purchaseTotals(candidates, ['r1', 'r2'], 'taxable')).toEqual({ supply: 12345, tax: 1234, total: 13579 })
    expect(purchasePayload({ ...form, supplierTotal: '13,579' }, candidates, 'q1').input).toEqual({ partnerId: 'mill',
      receiptIds: ['r1', 'r2'], issueDate: '2026-12-01', taxType: 'taxable', supplierInvoiceNumber: 'T-1', supplierTotal: 13579,
      note: null, requestId: 'q1' })
    expect(purchasePayload({ ...form, supplierTotal: '13580' }, candidates, 'q1').error)
      .toBe("The supplier's total 13,580 is not the 13,579 the receipts work out to.")
    expect(purchasePayload({ ...form, receiptIds: [] }, candidates, 'q1').error).toBe('Choose at least one receipt.')
  })
})
