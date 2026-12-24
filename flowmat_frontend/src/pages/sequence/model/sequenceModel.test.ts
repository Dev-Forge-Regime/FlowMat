import { describe, expect, it } from 'vitest'
import type { SequenceBaselineDto } from '../../../entities/production/api/useSequenceSnapshot'
import { countDifference, durationText, endDifference, leftOutReason, minutesDifference, sameOrder, totals } from './sequenceModel'

const baseline = (order: string[], ends: (string | null)[], late: number[] = [], unplaced = 0): SequenceBaselineDto => ({
  order, changeoverMinutes: 30, lateMinutes: late.reduce((sum, one) => sum + one, 0), unplaced,
  placements: order.map((workOrderNumber, index) => ({ workOrderNumber, start: null, end: ends[index], changeoverMinutes: 0,
    lateMinutes: late[index] ?? 0, lateBasis: 'due_date' as const })),
})

describe('sequence comparison', () => {
  it('words minutes and differences', () => {
    expect(durationText(5)).toBe('5 min')
    expect(durationText(120)).toBe('2 h')
    expect(durationText(125)).toBe('2 h 5 min')
    expect(minutesDifference(60, 30)).toBe('30 min less')
    expect(minutesDifference(30, 90)).toBe('1 h more')
    expect(minutesDifference(30, 30)).toBe('same')
    expect(countDifference(2, 1)).toBe('1 fewer')
    expect(endDifference('2030-01-07T10:00:00Z', '2030-01-07T09:00:00Z')).toBe('1 h earlier')
    expect(endDifference(null, '2030-01-07T09:00:00Z')).toBe('—')
  })

  it('totals an order: who is late and when the last one ends, unknown when one does not fit', () => {
    const fits = baseline(['a', 'b'], ['2030-01-07T12:00:00Z', '2030-01-07T11:00:00Z'], [0, 15])
    expect(totals(fits)).toEqual({ changeoverMinutes: 30, lateMinutes: 15, lateOrders: 1, lastEnd: '2030-01-07T12:00:00Z' })
    expect(totals(baseline(['a', 'b'], ['2030-01-07T12:00:00Z', null], [], 1)).lastEnd).toBeNull()
  })

  it('knows when the suggestion is the plan, and translates why an order was left out', () => {
    expect(sameOrder(baseline(['a', 'b'], [null, null]), baseline(['a', 'b'], [null, null]))).toBe(true)
    expect(sameOrder(baseline(['a', 'b'], [null, null]), baseline(['b', 'a'], [null, null]))).toBe(false)
    expect(leftOutReason('no target item')).toBe('no target item')
    expect(leftOutReason('something new')).toBe('something new')
  })
})
