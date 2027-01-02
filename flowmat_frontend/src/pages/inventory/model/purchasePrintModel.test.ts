import { describe, expect, it } from 'vitest'
import type { PurchaseOrderDto, PurchaseOrderLineDto } from '../../../entities/purchasing/api/usePurchaseOrders'
import { purchasePrint } from './purchasePrintModel'

const line = (overrides: Partial<PurchaseOrderLineDto> = {}): PurchaseOrderLineDto => ({
  lineId: 'l1', lineNo: 1, itemId: 'flour', itemCode: 'FLOUR', itemName: 'Flour', unitCode: 'kg', lotTracked: false, quantity: 10,
  receivedQuantity: 0, remainingQuantity: 10, expectedDate: null, note: null, ...overrides,
})
const yeast = line({ lineId: 'l2', lineNo: 2, itemId: 'yeast', itemCode: 'YEAST' })
const order = (overrides: Partial<PurchaseOrderDto> = {}): PurchaseOrderDto => ({
  purchaseOrderId: 'po1', projectId: 'p', orderNumber: 'PO-0001', supplierName: 'Mill', status: 'ordered', expectedDate: '2041-09-10',
  note: null, createdBy: 'kim', createdAt: '2041-09-01T09:00:00', orderedBy: 'kim', orderedAt: '2041-09-01T09:05:00', endedBy: null,
  endedAt: null, endReason: null, lines: [line(), yeast], receipts: [], ...overrides,
})
const none = new Map<string, string>()

describe('purchasePrint', () => {
  it('adds up the priced lines and counts the others', () => {
    const found = purchasePrint(order({ lines: [line({ unitPrice: 125.35 }), yeast] }), none, 'taxable')
    expect(found.amounts).toMatchObject({ lines: { l1: 1254 }, supply: 1254, tax: 125, total: 1379 })
    expect(found.unpriced).toBe(1)
    expect(purchasePrint(order({ lines: [line({ unitPrice: 125.35 })] }), none, 'exempt').amounts.tax).toBe(0)
  })

  it('keeps the code a line was ordered with over the usual one now', () => {
    const codes = new Map([['flour', 'MC-77'], ['yeast', 'MC-78']])
    const found = purchasePrint(order({ lines: [line({ supplierItemCode: 'MC-12' }), yeast] }), codes, 'taxable')
    expect(found.lines.map((one) => one.theirCode)).toEqual(['MC-12', 'MC-78'])
    expect(found.coded).toBe(true)
    expect(purchasePrint(order(), none, 'taxable').coded).toBe(false)
  })

  it('shows days by line only when they differ, and says when there is a note to ask about', () => {
    expect(purchasePrint(order(), none, 'taxable')).toMatchObject({ dated: false, noted: false })
    const found = purchasePrint(order({ lines: [line({ expectedDate: '2041-09-12', note: 'for the big order' }), yeast] }), none, 'taxable')
    expect(found).toMatchObject({ dated: true, noted: true })
    expect(found.lines.map((one) => one.expectedDate)).toEqual(['2041-09-12', '2041-09-10'])
    expect(purchasePrint(order({ note: 'For SO-0001' }), none, 'taxable').noted).toBe(true)
  })
})
