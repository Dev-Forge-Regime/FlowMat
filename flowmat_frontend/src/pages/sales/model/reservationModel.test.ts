import { describe, expect, it } from 'vitest'
import type { ReservationOptionsDto } from '../../../entities/sales/api/useReservations'
import { holdLabel, reservationPayload, suggestedHolds } from './reservationModel'

const options: ReservationOptionsDto = {
  salesOrderId: 'so-1', orderNumber: 'SO-0001',
  lines: [{ orderLineId: 'l1', lineNo: 1, itemId: 'bread', itemCode: 'BREAD', itemName: 'Bread', unitCode: 'ea',
    orderedQuantity: 8, shippedQuantity: 0, heldQuantity: 2, leftToReserve: 6,
    stock: [{ inventoryId: 'made', location: 'B1', lotId: 'lot-m', lotNo: 'M', expiryDate: null, availableQuantity: 5, madeForLine: true },
      { inventoryId: 'old', location: 'A1', lotId: 'lot-o', lotNo: 'O', expiryDate: '2041-10-01', availableQuantity: 4, madeForLine: false }],
    suggested: [{ inventoryId: 'made', quantity: 5 }, { inventoryId: 'old', quantity: 1 }] }],
}

describe('reservationModel', () => {
  it('starts from the suggestion, the LOT made for the line first, and sends numbers', () => {
    const picks = suggestedHolds(options)
    expect(reservationPayload(options, picks, 'req-1')).toEqual({ error: null, input: { salesOrderId: 'so-1', requestId: 'req-1',
      lines: [{ orderLineId: 'l1', inventoryId: 'made', quantity: 5 }, { orderLineId: 'l1', inventoryId: 'old', quantity: 1 }] } })
    expect(holdLabel(options.lines[0].stock[0])).toBe('B1 · LOT M · 5 available · made for this line')
  })

  it('refuses more than the line can still hold and more than a record has', () => {
    expect(reservationPayload(options, { l1: [{ inventoryId: 'made', quantity: '5' }, { inventoryId: 'old', quantity: '2' }] }, 'r').error)
      .toBe('Line 1: only 6 is left to hold.')
    expect(reservationPayload(options, { l1: [{ inventoryId: 'old', quantity: '5' }] }, 'r').error)
      .toBe('More is picked from one stock record than it has available.')
    expect(reservationPayload(options, { l1: [] }, 'r').error).toBe('Pick the stock to hold.')
  })
})
