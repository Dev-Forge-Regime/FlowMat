import { useWorkOrderRunningComparisonQuery } from '../../../entities/production/api/useWorkOrderRunningComparison'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from './runDisplay'
import { t } from '../../../shared/i18n/t'

/**
 * The work order's planned running time beside the running time its runs recorded (docs/domain/equipment-setup-cost.md
 * ER9). Shown when there is either; never added to material cost.
 */
export function WorkOrderRunningComparison({ workOrderId }: { workOrderId: string }) {
  const query = useWorkOrderRunningComparisonQuery(workOrderId)
  const value = query.data && typeof query.data.actualMinutes === 'number' ? query.data : undefined
  if (query.isError) return <p role="alert" className="ui-caption">{errorMessage(query.error, t('Could not compare the running time.'))}</p>
  if (!value || (value.plannedMinutes == null && value.actualMinutes === 0)) return null
  const planned = value.plannedMinutes == null ? t('no planned time')
    : `${t('{minutes} min', { minutes: value.plannedMinutes })}${value.capacityPerHour != null ? ` ${t('at {rate}/h', { rate: formatQty(value.capacityPerHour) })}` : ''}${
      value.efficiencyPercent != null && value.efficiencyPercent !== 100 ? ` × ${formatQty(value.efficiencyPercent)}%` : ''}`
      + (value.plannedCost == null ? ` · ${t('cost unknown')}` : ` · ${t('{cost} at today\'s rate', { cost: formatQty(value.plannedCost) })}`)
  const actual = value.runs === 0 ? t('no run yet')
    : [
      t('{minutes} min', { minutes: value.actualMinutes }),
      value.actualCostComplete ? formatQty(value.actualCost) : t('{cost} known so far', { cost: formatQty(value.actualCost) }),
    ].join(' · ') + ' ' + (value.runs === 1 ? t('over {count} run', { count: value.runs }) : t('over {count} runs', { count: value.runs }))
  return <section aria-label={t('Running time planned and actual')} className="ui-order-part">
    <strong>{t('Running time')}</strong>
    <div>{t('Planned: {value}', { value: planned })}</div>
    <div>{t('Actual: {value}', { value: actual })}</div>
    {value.plannedMinutes != null && value.runs > 0 && (
      <div className="inspector-hint">
        {value.actualMinutes - value.plannedMinutes === 0 ? t('As planned')
          : t(value.actualMinutes > value.plannedMinutes ? '{minutes} min more than planned' : '{minutes} min less than planned', { minutes: Math.abs(value.actualMinutes - value.plannedMinutes) })}
      </div>
    )}
  </section>
}
