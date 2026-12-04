import { describe, expect, it } from 'vitest'
import type { SalesShipmentDto } from '../../../entities/sales/api/useSalesShipments'
import type { SalesReturnDto } from '../../../entities/sales/api/useSalesReturns'
import { returnPayload, returnableLines } from './returnModel'

const shipment = (status: 'shipped' | 'cancelled') => ({ shipmentId: 'sh-1', shipmentNumber: 'SH-0001', status,
  lines: [{ lineId: 'sl-1', itemCode: 'BREAD', lotNo: 'L7', quantity: 6 }] }) as unknown as SalesShipmentDto
const returned = (quantity: number, status: 'returned' | 'cancelled') =>
  ({ shipmentLineId: 'sl-1', quantity, status }) as unknown as SalesReturnDto

describe('returnModel', () => {
  it('lists what can still come back, less returns that are not cancelled', () => {
    const lines = returnableLines([shipment('shipped'), { ...shipment('cancelled'), shipmentId: 'sh-2' }],
      [returned(2, 'returned'), returned(3, 'cancelled')])
    expect(lines).toEqual([{ shipmentLineId: 'sl-1', left: 4, label: 'SH-0001 · BREAD · LOT L7 · 4 can come back' }])
    expect(returnPayload({ shipmentLineId: 'sl-1', quantity: '1.5', location: ' ', replace: true, returnedOn: '2041-09-03',
      reason: ' Torn ' }, lines, 'r')).toEqual({ error: null, input: { shipmentLineId: 'sl-1', quantity: 1.5, location: null,
      replace: true, returnedOn: '2041-09-03', reason: 'Torn', requestId: 'r' } })
  })

  it('refuses more than can come back and a return without a reason', () => {
    const lines = returnableLines([shipment('shipped')], [])
    const form = { shipmentLineId: 'sl-1', quantity: '7', location: '', replace: false, returnedOn: '2041-09-03', reason: 'x' }
    expect(returnPayload(form, lines, 'r').error).toBe('Only 6 can come back.')
    expect(returnPayload({ ...form, quantity: '1', reason: ' ' }, lines, 'r').error).toBe('Say why it came back.')
  })
})
