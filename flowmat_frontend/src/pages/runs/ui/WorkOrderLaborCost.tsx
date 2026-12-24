import { useWorkOrderLaborCostQuery } from '../../../entities/production/api/useLaborCost'
import { useIsProjectOwner } from '../../../entities/project/api/useIsProjectOwner'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { laborCostPersonText, laborCostText } from '../model/laborCostModel'
import { t } from '../../../shared/i18n/t'

/** What the worked time of the work order's runs cost, for the project owner only (docs/architecture/adr/ADR-025-worker-labor-cost.md). */
export function WorkOrderLaborCost({ projectId, workOrderId }: { projectId: string; workOrderId: string }) {
  const owner = useIsProjectOwner(projectId)
  const query = useWorkOrderLaborCostQuery(workOrderId, owner)
  if (!owner) return null
  if (query.isError) return <p role="alert" className="ui-caption">{errorMessage(query.error, t('Could not load the labor cost.'))}</p>
  const data = query.data && Array.isArray(query.data.people) ? query.data : undefined
  if (!data || data.workedMinutes === 0) return null
  return (
    <section aria-label={t('Labor cost of the runs')} className="ui-follow--snug ui-caption">
      <div>{data.runs === 1 ? t('{count} run', { count: data.runs }) : t('{count} runs', { count: data.runs })} · {t('{minutes} min', { minutes: data.workedMinutes })} · {laborCostText(data)}</div>
      {data.people.map((person) => <div key={person.userId} className="inspector-hint">{laborCostPersonText(person)}</div>)}
    </section>
  )
}
