import { dateLocale } from '../../../shared/lib/dateLocale'
import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useEquipmentQuery } from '../../../entities/catalog/api/useEquipment'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useSequenceSnapshotQuery, type SequenceBaselineDto, type SequenceSnapshotDto } from '../../../entities/production/api/useSequenceSnapshot'
import { useProjectOpenWorkOrdersQuery } from '../../../entities/production/api/useWorkOrders'
import { editionAllows, useProjectEditionQuery } from '../../../entities/project/api/useProjectEdition'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { PageHeader } from '../../../shared/ui/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../../../shared/ui/States'
import { dateInputValue, parseDateInput, shiftWeeks, weekRange, weekStart } from '../../inventory/model/equipmentLoadModel'
import { countDifference, durationText, endDifference, leftOutReason, minutesDifference, sameOrder, totals } from '../model/sequenceModel'
import './sequence.css'

const when = (value: string | null) => (value ? new Date(value).toLocaleString(dateLocale(), { dateStyle: 'short', timeStyle: 'short' }) : '—')

/**
 * One equipment's week: the planned order of its work orders beside the order the current changeover rule suggests
 * (docs/architecture/adr/ADR-039-work-order-sequence-optimizer.md). Read only: saving, approving and applying a suggestion
 * are a later step, so there is nothing here that changes a work order.
 */
export function SequenceRoute() {
  const { projectId = '' } = useParams()
  const edition = useProjectEditionQuery(projectId)
  if (edition.isLoading) return <div className="app-page"><LoadingState message={t('Loading...')} /></div>
  if (!editionAllows(edition.data, 'mes')) {
    return (
      <div className="app-page">
        <PageHeader title={t('Work order sequence')} />
        <EmptyState message={t('This project has the MES module off.')}>
          <Link to={`/projects/${encodeURIComponent(projectId)}/settings`}>{t('Settings')}</Link>
        </EmptyState>
      </div>
    )
  }
  return <SequenceComparison projectId={projectId} />
}

function SequenceComparison({ projectId }: { projectId: string }) {
  const [search, setSearch] = useSearchParams()
  const [start, setStart] = useState(() => weekStart(new Date()))
  const from = useMemo(() => weekRange(start).from, [start])
  const equipment = useEquipmentQuery(projectId)
  const list = equipment.data ?? []
  const chosen = list.find((one) => one.equipmentId === search.get('equipment')) ?? list[0]
  const snapshot = useSequenceSnapshotQuery(projectId, chosen?.equipmentId ?? '', from)

  return (
    <div className="app-page">
      <PageHeader title={t('Work order sequence')} />
      <p className="ui-lede">
        {t('Compares the planned order of one equipment\'s work orders in a week with an order that cuts changeover time. It is only a suggestion: nothing is changed.')}
      </p>
      {equipment.isPending && <LoadingState message={t('Loading equipment...')} />}
      {equipment.isError && <ErrorState message={errorMessage(equipment.error, t('Equipment could not be loaded.'))}
        onRetry={() => void equipment.refetch()} />}
      {equipment.isSuccess && list.length === 0 && (
        <EmptyState message={t('No equipment has been added.')}>
          <Link to={`/projects/${encodeURIComponent(projectId)}/inventory?tab=equipment`}>{t('Add equipment')}</Link>
        </EmptyState>
      )}
      {chosen && (
        <>
          <div className="ui-wrap-row">
            <label>{t('Equipment')}{' '}
              <select value={chosen.equipmentId} onChange={(event) => setSearch({ equipment: event.target.value }, { replace: true })}>
                {list.map((one) => <option key={one.equipmentId} value={one.equipmentId}>
                  {one.equipmentCode ? `${one.equipmentCode} · ` : ''}{one.equipmentName}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => setStart(shiftWeeks(start, -1))}>{t('Previous week')}</button>
            <label>{t('Week of')}{' '}<input type="date" value={dateInputValue(start)} onChange={(event) => {
              const picked = parseDateInput(event.target.value)
              if (picked) setStart(weekStart(picked))
            }} /></label>
            <button type="button" onClick={() => setStart(shiftWeeks(start, 1))}>{t('Next week')}</button>
          </div>
          {snapshot.isPending && <LoadingState message={t('Loading...')} />}
          {snapshot.isError && <ErrorState message={errorMessage(snapshot.error, t('The comparison could not be loaded.'))}
            onRetry={() => void snapshot.refetch()} />}
          {snapshot.data && <Result projectId={projectId} snapshot={snapshot.data} />}
        </>
      )}
    </div>
  )
}

function Result({ projectId, snapshot }: { projectId: string; snapshot: SequenceSnapshotDto }) {
  const items = useItemsQuery(projectId).data ?? []
  const orders = useProjectOpenWorkOrdersQuery(projectId).data ?? []
  const itemCode = new Map(items.map((item) => [item.itemId, item.itemCode]))
  const titles = new Map(orders.map((order) => [order.workOrderId, order.workOrderTitle]))
  const jobs = new Map(snapshot.jobs.map((job) => [job.workOrderNumber, job]))
  const { plan, currentRule, leftOut } = snapshot

  const leftOutList = leftOut.length > 0 && (
    <section aria-label={t('Left out')}>
      <h2>{t('Left out')}</h2>
      <ul>{leftOut.map((one) => <li key={one.workOrderNumber}>{one.workOrderNumber}: {leftOutReason(one.reason)}</li>)}</ul>
    </section>
  )
  if (snapshot.jobs.length === 0) {
    return (
      <>
        <EmptyState message={leftOut.length > 0 ? t('No work order of this week has what a comparison needs.')
          : t('No work order is planned on this equipment this week.')} />
        {leftOutList}
      </>
    )
  }
  const movable = snapshot.jobs.filter((job) => !job.fixed).length
  const unplaced = Math.max(plan.unplaced, currentRule.unplaced)
  const before = totals(plan)
  const after = totals(currentRule)

  const table = (name: string, baseline: SequenceBaselineDto) => (
    <section aria-label={name}>
      <h2>{name}</h2>
      <div className="ui-scroll-x">
        <table aria-label={name} data-width="full">
          <thead><tr>
            <th className="num">{t('No.')}</th><th>{t('Work order')}</th><th>{t('Start')}</th><th>{t('End')}</th>
            <th className="num">{t('Changeover')}</th><th>{t('Late')}</th>
          </tr></thead>
          <tbody>{baseline.placements.map((placement, index) => {
            const job = jobs.get(placement.workOrderNumber)
            return (
              <tr key={placement.workOrderNumber}>
                <td className="num">{index + 1}</td>
                <td>
                  <code>{placement.workOrderNumber}</code>{job?.fixed ? ` · ${t('running')}` : ''}
                  <div className="inspector-hint">{[job && titles.get(job.workOrderId), job && itemCode.get(job.item)].filter(Boolean).join(' · ')}</div>
                </td>
                <td>{when(placement.start)}</td>
                <td>{when(placement.end)}</td>
                <td className="num">{durationText(placement.changeoverMinutes)}</td>
                <td>
                  {placement.lateMinutes === null ? t('does not fit') : placement.lateMinutes === 0 ? t('on time')
                    : t('{duration} late', { duration: durationText(placement.lateMinutes) })}
                  <div className="inspector-hint">{placement.lateBasis === 'due_date' ? t('against the due date') : t('against the planned end')}</div>
                </td>
              </tr>
            )
          })}</tbody>
        </table>
      </div>
    </section>
  )

  return (
    <div className="sequence-result">
      {movable < 2 && <p role="note">{t('There is nothing to reorder: fewer than two work orders can move.')}</p>}
      {movable >= 2 && sameOrder(plan, currentRule) && <p role="note">{t('The suggestion is the planned order itself.')}</p>}
      {unplaced > 0 ? (
        <p role="note">{t('The totals cannot be compared: {count} of the work orders do not fit into the equipment\'s available time.', { count: unplaced })}</p>
      ) : (
        <section aria-label={t('Difference')}>
          <h2>{t('Difference')}</h2>
          {/* Said in words above the figures: the rule does not look at dates, and can cost far more in lateness than it saves. */}
          {(after.lateOrders > before.lateOrders || after.lateMinutes > before.lateMinutes) && (
            <p role="note" className="ui-warning">
              {after.lateOrders - before.lateOrders === 1 ? t('Following this suggestion, 1 more work order would be late.')
                : after.lateOrders > before.lateOrders
                  ? t('Following this suggestion, {count} more work orders would be late.', { count: after.lateOrders - before.lateOrders })
                  : t('Following this suggestion, the work would be {duration} later in all.', { duration: durationText(after.lateMinutes - before.lateMinutes) })}
            </p>
          )}
          <div className="ui-scroll-x">
            <table aria-label={t('Difference')} data-width="full">
              <thead><tr><th>{t('Measure')}</th><th>{t('Planned order')}</th><th>{t('Suggested order')}</th><th>{t('Change')}</th></tr></thead>
              <tbody>
                <tr><th scope="row">{t('Changeover time')}</th><td>{durationText(before.changeoverMinutes)}</td>
                  <td>{durationText(after.changeoverMinutes)}</td><td>{minutesDifference(before.changeoverMinutes, after.changeoverMinutes)}</td></tr>
                <tr><th scope="row">{t('Total lateness')}</th><td>{durationText(before.lateMinutes)}</td>
                  <td>{durationText(after.lateMinutes)}</td><td>{minutesDifference(before.lateMinutes, after.lateMinutes)}</td></tr>
                <tr><th scope="row">{t('Late work orders')}</th><td>{before.lateOrders}</td>
                  <td>{after.lateOrders}</td><td>{countDifference(before.lateOrders, after.lateOrders)}</td></tr>
                <tr><th scope="row">{t('Last end')}</th><td>{when(before.lastEnd)}</td>
                  <td>{when(after.lastEnd)}</td><td>{endDifference(before.lastEnd, after.lastEnd)}</td></tr>
              </tbody>
            </table>
          </div>
          <p className="inspector-hint">{t('The suggestion looks only at changeover time, not at due dates, so it can make work later.')}</p>
        </section>
      )}
      <div className="sequence-columns">
        {table(t('Planned order'), plan)}
        {table(t('Suggested order'), currentRule)}
      </div>
      {leftOutList}
    </div>
  )
}
