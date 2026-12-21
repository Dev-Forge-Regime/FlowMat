import { useRunQualityChecklistQuery } from '../../../entities/quality/api/useInspectionStandards'
import { checklistSummary, limitsText } from '../../../entities/quality/model/standardModel'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { t } from '../../../shared/i18n/t'

const STATUS = {
  missing: { label: 'Not checked', color: 'var(--warning)' },
  pass: { label: '✓ Pass', color: '#166534' },
  fail: { label: '✕ Fail', color: 'var(--danger)' },
} as const

/**
 * The inspection standards of what this run makes and how each went (docs/domain/inspection-standard.md). Shows
 * nothing when those items have no standards.
 */
export function RunQualityChecklist({ projectId, productionRunId }: { projectId: string; productionRunId: string }) {
  const checklistQuery = useRunQualityChecklistQuery(projectId, productionRunId)
  const checklist = checklistQuery.data
  if (checklistQuery.isError) {
    return <p role="alert" className="ui-danger ui-caption">{errorMessage(checklistQuery.error, t('Failed to load the checklist.'))}</p>
  }
  if (!checklist || checklist.lines.length === 0) return null
  const attention = checklist.requiredMissing > 0 || checklist.failed > 0
  return (
    <section aria-label={t('Quality checklist')} className="ui-group ui-group--tight">
      <h4 className="ui-mb4">{t('Checklist')}</h4>
      <p role="status" className="ui-mb6 ui-small" style={{ color: attention ? 'var(--warning)' : '#166534' }}>
        {checklistSummary(checklist)}
      </p>
      <table aria-label={t('Checks for this run')} data-width="full" data-size="caption">
        <thead>
          <tr className="ui-left"><th>{t('Item')}</th><th>{t('Check')}</th><th>{t('Limits')}</th><th>{t('Required')}</th><th>{t('Result')}</th></tr>
        </thead>
        <tbody>
          {checklist.lines.map((line) => (
            <tr key={line.standardId}>
              <td>{line.itemCode ?? line.itemId}</td>
              <td>{line.inspectionType}</td>
              <td>{limitsText(line.standardMin, line.standardMax, line.unit)}</td>
              <td>{line.required ? t('yes') : t('no')}</td>
              <td style={{ color: STATUS[line.status].color }}>
                {t(STATUS[line.status].label)}
                {line.measuredValue !== null && ` (${line.measuredValue}${line.unit ? ` ${line.unit}` : ''})`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
