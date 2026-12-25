import { useMemo, useState } from 'react'
import { useEquipmentLoadQuery } from '../../../entities/production/api/useEquipmentLoad'
import { useProjectOpenWorkOrdersQuery } from '../../../entities/production/api/useWorkOrders'
import { useProjectRole } from '../../../entities/project/api/useProjectRole'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import {
  changeoverPlanText,
  dateInputValue,
  loadLabel,
  loadTone,
  orderLine,
  parseDateInput,
  shiftWeeks,
  weekRange,
  weekStart,
  type LoadTone,
} from '../model/equipmentLoadModel'
import { formatHours } from '../model/equipmentScheduleModel'
import { LoadOrderMove } from './LoadOrderMove'
import { LoadTimeline } from './LoadTimeline'
import { t, nameOf } from '../../../shared/i18n/t'

const TONE: Record<LoadTone, string> = { over: 'var(--danger)', high: 'var(--warning)', ok: 'var(--success)', idle: 'var(--border)' }

/**
 * A week of equipment load (docs/domain/equipment-load.md): each equipment's available hours against what its approved and
 * running orders need, with drafts shown apart. Orders that run past the week count in proportion. An order can be moved to
 * a new start from here (M1-M4).
 */
export function EquipmentLoadBoard({ projectId }: { projectId: string }) {
  const [start, setStart] = useState(() => weekStart(new Date()))
  const range = useMemo(() => weekRange(start), [start])
  const query = useEquipmentLoadQuery(projectId, range.from, range.to, true)
  const rows = query.data?.equipment ?? []
  const role = useProjectRole(projectId)
  const orders = useProjectOpenWorkOrdersQuery(projectId).data
  const byId = new Map((Array.isArray(orders) ? orders : []).map((order) => [order.workOrderId, order]))

  return (
    <section aria-label={t('Equipment load')} className="ui-grid ui-caption">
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
      {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
      {query.data && rows.length === 0 && <p className="inspector-hint">{t('No equipment has been added.')}</p>}
      {rows.length > 0 && <table aria-label={t('Load by equipment')} data-width="full">
        <thead><tr><th className="ui-cell--snug inv-cell-top">{t('Equipment')}</th><th className="ui-cell--snug inv-cell-top">{t('Available')}</th><th className="ui-cell--snug inv-cell-top">{t('Planned')}</th>
          <th className="ui-cell--snug inv-cell-top">{t('Drafts')}</th><th className="ui-cell--snug inv-cell-top">{t('Load')}</th><th className="ui-cell--snug inv-cell-top">{t('Orders')}</th></tr></thead>
        <tbody>{rows.map((row) => {
          const tone = loadTone(row)
          return <tr key={row.equipmentId} className="ui-row--top">
            <td className="ui-cell--snug inv-cell-top">{row.equipmentCode ?? row.equipmentName}
              {row.equipmentStatus !== 'active' && <div className="inspector-hint">{nameOf('equipmentStatus', row.equipmentStatus)}</div>}
              {row.efficiencyPercent != null && row.efficiencyPercent !== 100
                && <div className="inspector-hint">{t('{percent}% efficient', { percent: formatQty(row.efficiencyPercent) })}</div>}
              {row.concurrentWorkOrders && <div className="inspector-hint">
                {row.concurrentLimit ? t('runs up to {count} orders side by side', { count: row.concurrentLimit }) : t('runs orders side by side')}</div>}
              {!row.calendarSet && <div className="inspector-hint">{t('no calendar')}</div>}</td>
            <td className="ui-cell--snug inv-cell-top">{formatHours(row.availableHours)}
              {row.downtimeHours > 0 && <div className="inspector-hint">{t('{hours} down', { hours: formatHours(row.downtimeHours) })}</div>}</td>
            <td className="ui-cell--snug inv-cell-top">{formatHours(row.plannedHours)}</td>
            <td className="ui-cell--snug inv-cell-top">{row.draftHours > 0 ? formatHours(row.draftHours) : '—'}</td>
            <td className="ui-cell--snug inv-cell-top ui-td--min110">
              <div className="ui-bar ui-bar--flush">
                <div style={{ width: `${Math.min(100, row.loadPercent ?? 0)}%`, background: TONE[tone] }} />
              </div>
              <span style={{ color: tone === 'over' ? TONE.over : undefined }}>{loadLabel(row)}{row.overloaded && ' ' + t('· Overloaded')}</span>
            </td>
            <td className="ui-cell--snug inv-cell-top">
              {row.orders.map((order) => <div key={order.workOrderId}>
                {orderLine(order)}
                {' '}<LoadOrderMove projectId={projectId} order={order} full={byId.get(order.workOrderId)} role={role} />
                {'setupCostEstimate' in order && <div className="inspector-hint">
                  {t('Setup estimate: {cost}', { cost: order.setupCostEstimate == null ? t('unknown') : formatQty(order.setupCostEstimate) })}
                </div>}
              </div>)}
              {row.changeovers && (
                <div className="inspector-hint" style={{ color: row.changeovers.suggestedOrder ? 'var(--warning)' : undefined }}>
                  {changeoverPlanText(row.changeovers)}
                </div>
              )}
              {row.unplannedOrders > 0 && <div className="inspector-hint">{t('{count} open order(s) without planned dates', { count: row.unplannedOrders })}</div>}
              {row.unmeasuredOrders > 0 && <div className="inspector-hint">
                {t('{count} order(s) without a quantity or capacity per hour are not counted', { count: row.unmeasuredOrders })}</div>}
            </td>
          </tr>
        })}</tbody>
      </table>}
      {rows.some((row) => row.orders.some((order) => 'setupCostEstimate' in order)) &&
        <p className="inspector-hint ui-flush">{t('Whole-order setup at current equipment rates; shown separately from material and actual costs.')}</p>}
      {rows.length > 0 && <LoadTimeline rows={rows} start={start} from={range.from} to={range.to} />}
    </section>
  )
}
