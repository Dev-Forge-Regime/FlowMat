import { t } from '../../../shared/i18n/t'
export type HistoryKind = 'worker' | 'equipment'

export interface HistoryEntry {
  historyId: string
  effectiveFrom: string | null
  action: 'saved' | 'removed'
  reason: string | null
  savedAt: string
  savedBy: string
  shifts: readonly { shiftStart: string; shiftEnd: string; workDays: readonly number[]; rotaWeek?: number }[]
  rota?: { weeks: number; startsOn: string } | null
}

export interface HistoryDifference { field: string; before: string; after: string; changed: boolean }

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function timeText(value: string): string {
  const parts = value.split(':')
  if (parts.length !== 3) return value
  const seconds = parts[2].includes('.') ? parts[2].replace(/0+$/, '').replace(/\.$/, '') : parts[2]
  return seconds === '00' ? parts.slice(0, 2).join(':') : `${parts[0]}:${parts[1]}:${seconds}`
}

function shiftsText(entry: HistoryEntry, kind: HistoryKind): string {
  if (entry.shifts.length === 0) return kind === 'equipment' ? t('Around the clock') : t('No shifts')
  return entry.shifts.map((shift) => {
    const week = kind === 'worker' && entry.rota ? `${t('Week {week}', { week: shift.rotaWeek ?? 1 })} · ` : ''
    const days = [...new Set(shift.workDays)].sort((a, b) => a - b).map((day) => t(DAYS[day - 1] ?? String(day))).join(', ')
    return `${week}${days} ${timeText(shift.shiftStart)}–${timeText(shift.shiftEnd)}`
  }).sort().join('; ')
}

/** Compare recorded settings; save metadata identifies the entries but does not change their settings. */
export function compareHistory(before: HistoryEntry, after: HistoryEntry, kind: HistoryKind): HistoryDifference[] {
  const row = (field: string, left: string, right: string): HistoryDifference => ({ field, before: left, after: right, changed: left !== right })
  const rota = (entry: HistoryEntry) => entry.rota ? t('Every {weeks} weeks from {date}', { weeks: entry.rota.weeks, date: entry.rota.startsOn }) : t('Weekly')
  const action = (entry: HistoryEntry) => entry.action === 'removed' ? t('Removed') : t('Saved')
  const from = (entry: HistoryEntry) => entry.effectiveFrom ?? t('From the start')
  return [
    row(t('Action'), action(before), action(after)),
    row(t('Applies from'), from(before), from(after)),
    row(t('Shifts'), shiftsText(before, kind), shiftsText(after, kind)),
    ...(kind === 'worker' ? [row(t('Rota'), rota(before), rota(after))] : []),
    row(t('Note'), before.reason ?? t('None'), after.reason ?? t('None')),
  ]
}
