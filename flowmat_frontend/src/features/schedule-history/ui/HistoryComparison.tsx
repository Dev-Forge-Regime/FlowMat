import { t } from '../../../shared/i18n/t'
import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState } from 'react'
import { compareHistory, type HistoryEntry, type HistoryKind } from '../model/compareHistory'

function entryLabel(entry: HistoryEntry, index: number): string {
  const at = new Date(entry.savedAt)
  const when = Number.isNaN(at.getTime()) ? entry.savedAt : at.toLocaleString(dateLocale())
  return `${index + 1}. ${when} · ${entry.savedBy} · ${entry.action === 'removed' ? t('removed') : t('saved')} · ${entry.effectiveFrom ?? t('from the start')}`
}

/** Uses the history already authorized and loaded by the containing panel. */
export function HistoryComparison({ entries, kind }: { entries: readonly HistoryEntry[]; kind: HistoryKind }) {
  const [open, setOpen] = useState(false)
  const [selection, setSelection] = useState<{ from?: string; to?: string }>({})
  const before = entries.find((entry) => entry.historyId === selection.from) ?? entries[1]
  const after = entries.find((entry) => entry.historyId === selection.to && entry.historyId !== before?.historyId)
    ?? entries.find((entry) => entry.historyId !== before?.historyId)
  if (!before || !after) return null
  const rows = compareHistory(before, after, kind)
  const changed = rows.filter((row) => row.changed).length
  return (
    <div className="ui-compare">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? t('Hide comparison') : t('Compare changes')}
      </button>
      {open && (
        <fieldset aria-label={t('History comparison')} className="ui-compare__box">
          <legend>{t('History comparison')}</legend>
          <p className="inspector-hint">{t('Choose two history entries to compare their saved settings.')}</p>
          <div className="ui-toolbar-end">
            <label className="ui-compare__pick">
              {t('Compare from')}
              <select aria-label={t('Compare from')} value={before.historyId} onChange={(event) => setSelection({ from: event.target.value, to: after.historyId })}>
                {entries.map((entry, index) => <option key={entry.historyId} value={entry.historyId} disabled={entry.historyId === after.historyId}>
                  {entryLabel(entry, index)}
                </option>)}
              </select>
            </label>
            <label className="ui-compare__pick">
              {t('Compare to')}
              <select aria-label={t('Compare to')} value={after.historyId} onChange={(event) => setSelection({ from: before.historyId, to: event.target.value })}>
                {entries.map((entry, index) => <option key={entry.historyId} value={entry.historyId} disabled={entry.historyId === before.historyId}>
                  {entryLabel(entry, index)}
                </option>)}
              </select>
            </label>
            <button type="button" onClick={() => setSelection({ from: after.historyId, to: before.historyId })}>{t('Swap entries')}</button>
          </div>
          <p role="status">{changed === 0 ? t('Saved settings are identical.') : changed === 1 ? t('{count} difference.', { count: changed }) : t('{count} differences.', { count: changed })}</p>
          <div className="ui-compare__scroll">
            <table aria-label={t('Saved settings comparison')} data-width="full" data-size="caption">
              <thead><tr><th scope="col">{t('Setting')}</th><th scope="col">{t('Compare from')}</th><th scope="col">{t('Compare to')}</th><th scope="col">{t('Change')}</th></tr></thead>
              <tbody>
                {rows.map((row) => <tr key={row.field} style={{ background: row.changed ? 'var(--surface-hover)' : undefined }}>
                  <th scope="row" className="ui-cell ui-left">{row.field}</th>
                  <td className="ui-cell ui-long-text">{row.before}</td>
                  <td className="ui-cell ui-long-text">{row.after}</td>
                  <td className="ui-cell">{row.changed ? t('Changed') : t('Unchanged')}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </fieldset>
      )}
    </div>
  )
}
