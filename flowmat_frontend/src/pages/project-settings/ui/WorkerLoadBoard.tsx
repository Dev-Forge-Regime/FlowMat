import { useMemo, useState } from 'react'
import { useWorkerLoadQuery } from '../../../entities/production/api/useWorkerLoad'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { dateInputValue, parseDateInput, shiftWeeks, weekRange, weekStart } from '../../inventory/model/equipmentLoadModel'
import { overlapText, workerLoadLabel, workerLoadTone, workerOrderLine, type WorkerLoadTone } from '../model/workerLoadModel'
import { t } from '../../../shared/i18n/t'

const TONE: Record<WorkerLoadTone, string> = { over: 'var(--danger)', high: 'var(--warning)', ok: 'var(--success)', idle: 'var(--border)' }

function hours(value: number): string {
  return `${Number(value.toFixed(2))} h`
}

/**
 * A week of worker load (docs/domain/worker-calendar.md WC22): each worker's shift hours against the approved and running
 * orders that name them, drafts apart, and the orders that want them at the same time.
 */
export function WorkerLoadBoard({ projectId }: { projectId: string }) {
  const [start, setStart] = useState(() => weekStart(new Date()))
  const range = useMemo(() => weekRange(start), [start])
  const query = useWorkerLoadQuery(projectId, range.from, range.to, true)
  const rows = Array.isArray(query.data?.workers) ? query.data.workers : []

  return (
    <section aria-label={t('Worker load')} className="ui-grid ui-caption">
      <div className="ui-wrap-row">
        <button type="button" onClick={() => setStart(shiftWeeks(start, -1))}>{t('Previous week')}</button>
        <label>{t('Week of')} <input type="date" value={dateInputValue(start)} onChange={(event) => {
          const picked = parseDateInput(event.target.value)
          if (picked) setStart(weekStart(picked))
        }} /></label>
        <button type="button" onClick={() => setStart(shiftWeeks(start, 1))}>{t('Next week')}</button>
        <button type="button" onClick={() => setStart(weekStart(new Date()))}>{t('This week')}</button>
        <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {query.isFetching ? t('Loading...') : t('Refresh')}</button>
      </div>
      {query.isError && <p role="alert">{errorMessage(query.error, t('Failed to load the worker load.'))}</p>}
      {rows.length > 0 && <div className="ui-scroll-x"><table aria-label={t('Load by worker')} data-width="full" data-align="left" data-density="load">
        <thead><tr><th>{t('Worker')}</th><th>{t('Shifts')}</th><th>{t('Planned')}</th>
          <th>{t('Drafts')}</th><th>{t('Load')}</th><th>{t('Orders')}</th></tr></thead>
        <tbody>{rows.map((row) => {
          const tone = workerLoadTone(row)
          return <tr key={row.userId} className="ui-row--top">
            <td>{row.userId}{row.owner ? t(' (owner)') : ''}</td>
            <td>{row.calendarSet ? hours(row.shiftHours) : '—'}</td>
            <td>{row.calendarSet ? hours(row.plannedHours) : '—'}</td>
            <td>{row.calendarSet && row.draftHours > 0 ? hours(row.draftHours) : '—'}</td>
            <td className="ui-td--min110">
              <div className="ui-bar ui-bar--flush">
                <div style={{ width: `${Math.min(100, row.loadPercent ?? 0)}%`, background: TONE[tone] }} />
              </div>
              <span style={{ color: tone === 'over' ? TONE.over : undefined }}>{workerLoadLabel(row)}{row.overloaded && ' ' + t('· Overloaded')}</span>
            </td>
            <td>
              {row.orders.map((order) => <div key={order.workOrderId}>{workerOrderLine(order, row.calendarSet)}</div>)}
              {row.overlaps.map((overlap) => (
                <div key={`${overlap.firstWorkOrderNumber}-${overlap.secondWorkOrderNumber}`} className="ui-warning">
                  {overlapText(overlap, row.calendarSet)}
                </div>
              ))}
              {row.unplannedOrders > 0 && <div className="inspector-hint">{t('{count} open order(s) without planned dates', { count: row.unplannedOrders })}</div>}
            </td>
          </tr>
        })}</tbody>
      </table></div>}
    </section>
  )
}
