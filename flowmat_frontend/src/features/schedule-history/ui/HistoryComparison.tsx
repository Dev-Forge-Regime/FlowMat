import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState } from 'react'
import { compareHistory, type HistoryEntry, type HistoryKind } from '../model/compareHistory'

function entryLabel(entry: HistoryEntry, index: number): string {
  const at = new Date(entry.savedAt)
  const when = Number.isNaN(at.getTime()) ? entry.savedAt : at.toLocaleString(dateLocale())
  return `${index + 1}. ${when} · ${entry.savedBy} · ${entry.action} · ${entry.effectiveFrom ?? 'from the start'}`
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
        {open ? 'Hide comparison' : 'Compare changes'}
      </button>
      {open && (
        <fieldset aria-label="History comparison" className="ui-compare__box">
          <legend>History comparison</legend>
          <p className="inspector-hint">Choose two history entries to compare their saved settings.</p>
          <div className="ui-toolbar-end">
            <label className="ui-compare__pick">
              Compare from
              <select aria-label="Compare from" value={before.historyId} onChange={(event) => setSelection({ from: event.target.value, to: after.historyId })}>
                {entries.map((entry, index) => <option key={entry.historyId} value={entry.historyId} disabled={entry.historyId === after.historyId}>
                  {entryLabel(entry, index)}
                </option>)}
              </select>
            </label>
            <label className="ui-compare__pick">
              Compare to
              <select aria-label="Compare to" value={after.historyId} onChange={(event) => setSelection({ from: before.historyId, to: event.target.value })}>
                {entries.map((entry, index) => <option key={entry.historyId} value={entry.historyId} disabled={entry.historyId === before.historyId}>
                  {entryLabel(entry, index)}
                </option>)}
              </select>
            </label>
            <button type="button" onClick={() => setSelection({ from: after.historyId, to: before.historyId })}>Swap entries</button>
          </div>
          <p role="status">{changed === 0 ? 'Saved settings are identical.' : `${changed} difference${changed === 1 ? '' : 's'}.`}</p>
          <div className="ui-compare__scroll">
            <table aria-label="Saved settings comparison" data-width="full" data-size="caption">
              <thead><tr><th scope="col">Setting</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Change</th></tr></thead>
              <tbody>
                {rows.map((row) => <tr key={row.field} style={{ background: row.changed ? 'var(--surface-hover)' : undefined }}>
                  <th scope="row" className="ui-cell ui-left">{row.field}</th>
                  <td className="ui-cell ui-long-text">{row.before}</td>
                  <td className="ui-cell ui-long-text">{row.after}</td>
                  <td className="ui-cell">{row.changed ? 'Changed' : 'Unchanged'}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </fieldset>
      )}
    </div>
  )
}
