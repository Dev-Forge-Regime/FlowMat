import { describe, expect, it } from 'vitest'
import type { ShippingOptionsDto } from '../../../entities/sales/api/useSalesShipments'
import { shipmentPayload, stockLabel, suggestedPicks } from './shipmentModel'

const options: ShippingOptionsDto = {
  salesOrderId: 'so-1', orderNumber: 'SO-0001',
  lines: [{ orderLineId: 'l1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
    orderedQuantity: 8, shippedQuantity: 0, remainingQuantity: 8,
    stock: [{ inventoryId: 'soon', location: 'B1', lotId: 'lot-s', lotNo: 'S', expiryDate: '2041-10-01', availableQuantity: 5 },
      { inventoryId: 'late', location: 'A1', lotId: 'lot-l', lotNo: 'L', expiryDate: '2041-11-01', availableQuantity: 5 }],
    suggested: [{ inventoryId: 'soon', quantity: 5 }, { inventoryId: 'late', quantity: 3 }] }],
}

describe('shipmentModel', () => {
  it('starts from the suggested picks and sends them as numbers', () => {
    const picks = suggestedPicks(options)
    expect(picks).toEqual({ l1: [{ inventoryId: 'soon', quantity: '5' }, { inventoryId: 'late', quantity: '3' }] })
    expect(shipmentPayload(options, picks, '2041-09-02', ' gate 2 ', 'req-1')).toEqual({ error: null, input: {
      salesOrderId: 'so-1', shippedOn: '2041-09-02', note: 'gate 2', requestId: 'req-1',
      lines: [{ orderLineId: 'l1', inventoryId: 'soon', quantity: 5 }, { orderLineId: 'l1', inventoryId: 'late', quantity: 3 }] } })
    expect(stockLabel(options.lines[0].stock[0])).toBe('B1 · LOT S · until 2041-10-01 · 5 available')
  })

  it('refuses more than is left, more than a record has, and nothing at all', () => {
    expect(shipmentPayload(options, { l1: [{ inventoryId: 'soon', quantity: '5' }, { inventoryId: 'late', quantity: '4' }] }, '2041-09-02', '', 'r')
      .error).toBe('Line 1: only 8 is left to ship.')
    expect(shipmentPayload(options, { l1: [{ inventoryId: 'soon', quantity: '6' }] }, '2041-09-02', '', 'r').error)
      .toBe('More is picked from one stock record than it has available.')
    expect(shipmentPayload(options, { l1: [] }, '2041-09-02', '', 'r').error).toBe('Pick what to ship.')
  })

  it('lets a line take what it holds on a record, and shares only the free part with other lines (ADR-066)', () => {
    const held: ShippingOptionsDto = { salesOrderId: 'so-1', orderNumber: 'SO-0001', lines: [
      { ...options.lines[0], stock: [{ inventoryId: 'made', location: 'B1', lotId: 'lot-m', lotNo: 'M', expiryDate: null,
        availableQuantity: 6, heldForLine: 4 }], suggested: [] },
      { ...options.lines[0], orderLineId: 'l2', lineNo: 2, stock: [{ inventoryId: 'made', location: 'B1', lotId: 'lot-m', lotNo: 'M',
        expiryDate: null, availableQuantity: 2, heldForLine: 0 }], suggested: [] }] }
    expect(stockLabel(held.lines[0].stock[0])).toBe('B1 · LOT M · 6 available · 4 held for this line')
    // Line 1 takes its 4 held and 1 free; line 2 the last free 1.
    expect(shipmentPayload(held, { l1: [{ inventoryId: 'made', quantity: '5' }], l2: [{ inventoryId: 'made', quantity: '1' }] },
      '2041-09-02', '', 'r').error).toBeNull()
    expect(shipmentPayload(held, { l1: [{ inventoryId: 'made', quantity: '5' }], l2: [{ inventoryId: 'made', quantity: '2' }] },
      '2041-09-02', '', 'r').error).toBe('More is picked from one stock record than it has available.')
  })
})
