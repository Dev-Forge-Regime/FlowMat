import type { WorkOrderDto } from '../../../shared/types/api'
import { zoneDay } from '../../inventory/model/bomModel'

/**
 * How a work order stands against its due date (docs/status/ROADMAP-2026-11-23.md MES-1), not against its planned end:
 * `late` when an open order is past its due day, or a completed one ended after it; `endsLate` when an open order is
 * planned to end after it; `onTime` otherwise. Null without a due date, and for a cancelled order. Days are the project's.
 */
export type DueState = 'late' | 'endsLate' | 'onTime'

export function dueState(
  order: Pick<WorkOrderDto, 'workOrderStatus' | 'plannedEndAt' | 'actualEndAt'> & { dueDate?: string | null },
  timeZone: string | null | undefined,
  now: Date = new Date(),
): DueState | null {
  const due = order.dueDate
  if (!due || order.workOrderStatus === 'cancelled') return null
  if (order.workOrderStatus === 'completed') {
    return order.actualEndAt && zoneDay(timeZone, new Date(order.actualEndAt)) > due ? 'late' : 'onTime'
  }
  if (zoneDay(timeZone, now) > due) return 'late'
  if (order.plannedEndAt && zoneDay(timeZone, new Date(order.plannedEndAt)) > due) return 'endsLate'
  return 'onTime'
}
