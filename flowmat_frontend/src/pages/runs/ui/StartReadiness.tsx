import { useWorkOrderReadinessQuery } from '../../../entities/production/api/useWorkOrderReadiness'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { orderedChecks, readinessHeadline } from '../model/readinessModel'
import { t } from '../../../shared/i18n/t'

/**
 * Readiness of the work order chosen in the start form (docs/domain/work-order-readiness.md): the headline and every check
 * that is not ok, so problems show before the run starts. It does not block the start; recording the run still checks stock.
 */
export function StartReadiness({ workOrderId }: { workOrderId: string }) {
  const query = useWorkOrderReadinessQuery(workOrderId, true)
  const readiness = query.data
  if (query.isLoading) return <p className="inspector-hint ui-flush ui-caption">{t('Checking readiness...')}</p>
  if (query.isError) {
    return <p role="alert" className="ui-danger ui-caption ui-flush">{errorMessage(query.error, t('Readiness could not be checked.'))}</p>
  }
  if (!readiness) return null
  const issues = orderedChecks(readiness).filter((check) => check.status !== 'ok')
  return (
    <div aria-label={t('Start readiness')} className="ui-stack--close ui-caption">
      <strong style={{ color: readiness.ready ? 'var(--success)' : 'var(--danger)' }}>{readinessHeadline(readiness)}</strong>
      {issues.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {issues.map((check) => (
            <li key={check.code} style={{ color: check.status === 'fail' ? 'var(--danger)' : 'var(--warning)' }}>{check.message}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
