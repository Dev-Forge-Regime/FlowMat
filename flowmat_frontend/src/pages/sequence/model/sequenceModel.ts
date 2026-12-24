import type { SequenceBaselineDto } from '../../../entities/production/api/useSequenceSnapshot'
import { t } from '../../../shared/i18n/t'

/** Minutes in words, to the minute: "2 h 5 min". */
export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return t('{minutes} min', { minutes: rest })
  return rest === 0 ? t('{hours} h', { hours }) : t('{hours} h {minutes} min', { hours, minutes: rest })
}

export interface SequenceTotals {
  changeoverMinutes: number
  lateMinutes: number
  lateOrders: number
  /** When the last work order ends; null when one does not fit. */
  lastEnd: string | null
}

export function totals(baseline: SequenceBaselineDto): SequenceTotals {
  const ends = baseline.placements.map((placement) => placement.end)
  return {
    changeoverMinutes: baseline.changeoverMinutes,
    lateMinutes: baseline.lateMinutes,
    lateOrders: baseline.placements.filter((placement) => (placement.lateMinutes ?? 0) > 0).length,
    lastEnd: baseline.unplaced > 0 || ends.length === 0 ? null
      : ends.reduce((last, end) => (end && last && Date.parse(end) > Date.parse(last) ? end : last), ends[0]),
  }
}

/** How the suggestion differs from the plan, in words, so a colour is never the only sign. */
export function minutesDifference(plan: number, suggestion: number): string {
  if (plan === suggestion) return t('same')
  return suggestion < plan ? t('{duration} less', { duration: durationText(plan - suggestion) })
    : t('{duration} more', { duration: durationText(suggestion - plan) })
}

export function countDifference(plan: number, suggestion: number): string {
  if (plan === suggestion) return t('same')
  return suggestion < plan ? t('{count} fewer', { count: plan - suggestion }) : t('{count} more', { count: suggestion - plan })
}

export function endDifference(plan: string | null, suggestion: string | null): string {
  if (!plan || !suggestion) return '—'
  const minutes = Math.round((Date.parse(suggestion) - Date.parse(plan)) / 60000)
  if (minutes === 0) return t('same')
  return minutes < 0 ? t('{duration} earlier', { duration: durationText(-minutes) })
    : t('{duration} later', { duration: durationText(minutes) })
}

export function sameOrder(one: SequenceBaselineDto, other: SequenceBaselineDto): boolean {
  return one.order.join('\n') === other.order.join('\n')
}

/** Why the server left a work order out of the comparison, in the screen's language. */
export function leftOutReason(reason: string): string {
  if (reason === 'no target item') return t('no target item')
  if (reason === 'no target quantity') return t('no target quantity')
  if (reason === 'the equipment has no capacity per hour') return t('the equipment has no capacity per hour')
  return reason
}
