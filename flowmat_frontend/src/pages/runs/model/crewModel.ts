import type { WorkOrderCrewDto } from '../../../entities/production/api/useWorkOrderCrew'
import { t } from '../../../shared/i18n/t'

function hours(value: number): string {
  return t('{hours} h', { hours: Number(value.toFixed(2)) })
}

/**
 * The crew in a line (docs/domain/worker-calendar.md WC15, WC40): "kim 16 h, lee 50% of 16 h, park (not working then)", or
 * each id alone without a planned window; "No crew named" when there is none.
 */
export function crewText(members: WorkOrderCrewDto['members']): string {
  if (members.length === 0) return t('No crew named')
  return members.map((member) => {
    const share = member.sharePercent ?? 100
    const name = share < 100 ? `${member.userId} ${share}%` : member.userId
    if (member.calendarSet === false) return t('{name} (no shifts)', { name })
    if (member.hoursInWindow == null) return name
    if (member.hoursInWindow <= 0) return t('{name} (not working then)', { name })
    return share < 100
      ? t('{name} of {hours}', { name, hours: hours(member.hoursInWindow) })
      : `${name} ${hours(member.hoursInWindow)}`
  }).join(', ')
}

/** Whether every share is a whole number from 1 to 100 (WC36). */
export function sharesValid(members: { sharePercent: number }[]): boolean {
  return members.every((member) => Number.isInteger(member.sharePercent) && member.sharePercent >= 1 && member.sharePercent <= 100)
}

/**
 * Why a suggestion starts later for its crew (docs/domain/worker-calendar.md WC26), e.g. " · waits for lee to be on shift ·
 * after WO-0007 (lee)"; empty when the crew did not move it.
 */
export function crewDelayNote(waitedFor: string[] | undefined,
  movedPast: { workOrderNumber: string; userIds: string[] }[] | undefined): string {
  const parts: string[] = []
  if (waitedFor && waitedFor.length > 0) parts.push(t('waits for {people} to be on shift', { people: waitedFor.join(", ") }))
  if (movedPast && movedPast.length > 0) {
    parts.push(t('after {orders}', { orders: movedPast.map((booking) => `${booking.workOrderNumber} (${booking.userIds.join(", ")})`).join(", ") }))
  }
  return parts.length > 0 ? ` · ${parts.join(' · ')}` : ''
}

/** Only the crew's problems in a suggested window, e.g. " · kim does not work then, lee has no shifts" (WC14). */
export function crewNote(crew: { userId: string; calendarSet: boolean; hours: number }[] | undefined): string {
  const problems = (crew ?? []).flatMap((member) => {
    if (!member.calendarSet) return [t('{userId} has no shifts', { userId: member.userId })]
    if (member.hours <= 0) return [t('{userId} does not work then', { userId: member.userId })]
    return []
  })
  return problems.length > 0 ? ` · ${problems.join(', ')}` : ''
}
