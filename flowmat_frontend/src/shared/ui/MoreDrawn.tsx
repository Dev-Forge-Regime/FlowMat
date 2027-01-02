import { t } from '../i18n/t'
import type { useFirstRows } from './firstRows'

/** Under a list drawn in parts (firstRows.ts): how many of all are shown, and the next ones. */
export function MoreDrawn({ list }: { list: ReturnType<typeof useFirstRows> }) {
  if (list.rows.length >= list.total) return null
  return <p className="ui-caption">
    {t('{shown} of {total}', { shown: list.rows.length, total: list.total })}{' '}
    <button type="button" onClick={list.more}>{t('Show more')}</button>
  </p>
}
