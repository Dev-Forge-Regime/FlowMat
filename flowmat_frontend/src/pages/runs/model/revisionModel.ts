import { t } from '../../../shared/i18n/t'
import type { WorkflowRevisionDto } from '../../../shared/types/api'

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** "2026-10-03 07:05", local time. */
function stamp(iso: string): string {
  const time = new Date(iso)
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} ${pad(time.getHours())}:${pad(time.getMinutes())}`
}

/** e.g. "published by demo-owner 2026-10-03 07:05", and for a retired one also "· retired by kim 2026-10-04 09:00". */
export function revisionLine(revision: WorkflowRevisionDto): string {
  const published = t('published by {who} {when}', { who: revision.publishedBy, when: stamp(revision.publishedAt) })
  if (revision.status !== 'retired') return published
  const who = revision.retiredBy
  const when = revision.retiredAt ? stamp(revision.retiredAt) : null
  const retired = who
    ? when ? t('retired by {who} {when}', { who, when }) : t('retired by {who}', { who })
    : when ? t('retired {when}', { when }) : t('retired')
  return `${published} · ${retired}`
}

/** The newest revision new runs can start from; the server lists the newest number first. */
export function latestPublished(revisions: WorkflowRevisionDto[]): WorkflowRevisionDto | null {
  return revisions
    .filter((revision) => revision.status === 'published')
    .reduce<WorkflowRevisionDto | null>((newest, revision) => (newest && newest.revisionNo > revision.revisionNo ? newest : revision), null)
}

/** "2 published, 1 retired". */
export function revisionCounts(revisions: WorkflowRevisionDto[]): string {
  const published = revisions.filter((revision) => revision.status === 'published').length
  return t('{published} published, {retired} retired', { published, retired: revisions.length - published })
}
