import { useWorkOrderSetupComparisonQuery } from '../../../entities/production/api/useWorkOrderSetupComparison'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from './runDisplay'
import { t } from '../../../shared/i18n/t'

/**
 * The work order's planned changeover beside the setups its runs recorded (docs/domain/equipment-setup-cost.md AS12).
 * Shown when there is either; never added to material cost.
 */
export function WorkOrderSetupComparison({ workOrderId }: { workOrderId: string }) {
  const query = useWorkOrderSetupComparisonQuery(workOrderId)
  const value = query.data && typeof query.data.actualMinutes === 'number' ? query.data : undefined
  if (query.isError) return <p role="alert" className="ui-caption">{errorMessage(query.error, 'Could not compare the setups.')}</p>
  if (!value || (value.plannedMinutes == null && value.actualMinutes === 0)) return null
  const planned = value.plannedMinutes == null ? 'no planned changeover'
    : `${value.plannedMinutes} min${value.plannedCost == null ? ' · cost unknown' : ` · ${formatQty(value.plannedCost)} at today's rate`}`
  const actual = value.runs === 0 ? 'no run yet'
    : `${value.actualMinutes} min · ${formatQty(value.actualCost)}${value.actualCostComplete ? '' : ' known so far'} over ${value.runs} run${value.runs === 1 ? '' : 's'}`
  return <section aria-label={t('Setup planned and actual')} className="ui-order-part">
    <strong>{t('Setup')}</strong>
    <div>Planned: {planned}</div>
    <div>Actual: {actual}</div>
    {value.plannedMinutes != null && value.runs > 0 && (
      <div className="inspector-hint">
        {value.actualMinutes - value.plannedMinutes === 0 ? 'As planned'
          : t('{plannedMinutes} min {plannedMinutes2} than planned', { plannedMinutes: Math.abs(value.actualMinutes - value.plannedMinutes), plannedMinutes2: value.actualMinutes > value.plannedMinutes ? 'more' : 'less' })}
      </div>
    )}
  </section>
}
