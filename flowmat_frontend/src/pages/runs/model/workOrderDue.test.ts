import { describe, expect, it } from 'vitest'
import { dueState } from './workOrderDue'

const zone = 'Asia/Seoul'
const now = new Date('2041-09-10T03:00:00Z')

describe('dueState', () => {
  it('judges an order by its due date, in the project day', () => {
    const open = { workOrderStatus: 'approved' as const, actualEndAt: null, dueDate: '2041-09-20' }
    expect(dueState({ ...open, plannedEndAt: '2041-09-19T10:00:00Z' }, zone, now)).toBe('onTime')
    // 2041-09-20T16:00Z is the 21st in Seoul: planned to end after the promise.
    expect(dueState({ ...open, plannedEndAt: '2041-09-20T16:00:00Z' }, zone, now)).toBe('endsLate')
    expect(dueState({ ...open, plannedEndAt: null }, zone, new Date('2041-09-20T16:00:00Z'))).toBe('late')
    expect(dueState({ workOrderStatus: 'completed', plannedEndAt: null, actualEndAt: '2041-09-21T01:00:00Z', dueDate: '2041-09-20' }, zone, now))
      .toBe('late')
  })

  it('has nothing to say without a due date or for a cancelled order', () => {
    expect(dueState({ workOrderStatus: 'draft', plannedEndAt: '2041-09-30T00:00:00Z', actualEndAt: null, dueDate: null }, zone, now)).toBeNull()
    expect(dueState({ workOrderStatus: 'cancelled', plannedEndAt: null, actualEndAt: null, dueDate: '2041-09-01' }, zone, now)).toBeNull()
  })
})
