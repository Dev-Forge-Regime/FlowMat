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
  if (query.isError) return <p role="alert" className="ui-caption">{errorMessage(query.error, t('Could not compare the setups.'))}</p>
  if (!value || (value.plannedMinutes == null && value.actualMinutes === 0)) return null
  const planned = value.plannedMinutes == null ? t('no planned changeover')
    : `${t('{minutes} min', { minutes: value.plannedMinutes })}${value.plannedCost == null ? ` · ${t('cost unknown')}` : ` · ${t('{cost} at today\'s rate', { cost: formatQty(value.plannedCost) })}`}`
  const actual = value.runs === 0 ? t('no run yet')
    : [
      t('{minutes} min', { minutes: value.actualMinutes }),
      value.actualCostComplete ? formatQty(value.actualCost) : t('{cost} known so far', { cost: formatQty(value.actualCost) }),
    ].join(' · ') + ' ' + (value.runs === 1 ? t('over {count} run', { count: value.runs }) : t('over {count} runs', { count: value.runs }))
  return <section aria-label={t('Setup planned and actual')} className="ui-order-part">
    <strong>{t('Setup')}</strong>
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
