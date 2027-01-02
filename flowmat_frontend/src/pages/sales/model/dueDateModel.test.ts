import { describe, expect, it } from 'vitest'
import type { SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { dateChangeText, dueDatesForm, movedDates, nextDue } from './dueDateModel'

const line = (lineNo: number, dueDate: string | null, shippedQuantity = 0) => ({ lineId: `l${lineNo}`, lineNo, quantity: 5, shippedQuantity, dueDate })
const order = (dueDate: string | null, lines: unknown[]) => ({ dueDate, lines }) as unknown as SalesOrderDto

describe('due dates by line', () => {
  it('shows the next day something is due, and how many days there are', () => {
    expect(nextDue(order('2041-03-10', [line(1, null), line(2, null)]))).toEqual({ date: '2041-03-10', days: 1 })
    expect(nextDue(order('2041-03-10', [line(1, null), line(2, '2041-03-05')]))).toEqual({ date: '2041-03-05', days: 2 })
    // What has shipped is no longer waited for, until everything has.
    expect(nextDue(order('2041-03-10', [line(1, null), line(2, '2041-03-05', 5)]))).toEqual({ date: '2041-03-10', days: 1 })
    expect(nextDue(order('2041-03-10', [line(2, '2041-03-05', 5)]))).toEqual({ date: '2041-03-05', days: 1 })
    expect(nextDue(order(null, [line(1, null), line(2, '2041-03-05')]))).toEqual({ date: '2041-03-05', days: 2 })
    expect(nextDue(order(null, [line(1, null)]))).toEqual({ date: null, days: 1 })
  })

  it('sends only the lines that moved, and nothing when none did', () => {
    const now = order('2041-03-10', [line(1, null), line(2, '2041-03-05'), line(3, '2041-03-01', 5)])
    const form = dueDatesForm(now)
    expect(form.lines).toEqual({ l1: '', l2: '2041-03-05' })
    expect(movedDates(now, form)).toBeNull()
    expect(movedDates(now, { ...form, lines: { ...form.lines, l2: '' } })).toEqual({ dueDate: '2041-03-10', lines: [{ lineId: 'l2', dueDate: null }] })
    expect(movedDates(now, { ...form, dueDate: '' })).toEqual({ dueDate: null, lines: [] })
  })

  it('says whose date moved from what to what', () => {
    const change = { changeId: 'c', lineId: null, lineNo: null, previousDate: null, dueDate: '2041-03-09', reason: 'asked', changedBy: 'u', changedAt: '' }
    expect(dateChangeText(change)).toBe('Order: no date → 2041-03-09 · asked')
    expect(dateChangeText({ ...change, lineId: 'l2', lineNo: 2, previousDate: '2041-03-01', dueDate: null })).toBe("Line 2: 2041-03-01 → the order's date · asked")
  })
})
