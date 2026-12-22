import { useInspectionStandardsQuery } from '../api/useInspectionStandards'
import { useQualityInspectionsQuery } from '../api/useQuality'
import { checklistCounts, checklistSummary, limitsText, receiptChecklist } from '../model/standardModel'
import { t } from '../../../shared/i18n/t'

const STATUS = {
  missing: { label: 'Not checked', color: 'var(--warning)' },
  pass: { label: '✓ Pass', color: '#166534' },
  fail: { label: '✕ Fail', color: 'var(--danger)' },
} as const

/**
 * The receipt checks of a LOT's item and how each went for this LOT (docs/domain/inspection-standard.md). It reads the
 * same standards and LOT inspections as the quality records under it, so it costs no extra request. Shows nothing when
 * the item has no receipt or any-stage checks.
 */
export function ReceiptChecklist({ projectId, lotId, itemId }: { projectId: string; lotId: string; itemId: string }) {
  const standards = useInspectionStandardsQuery(projectId).data ?? []
  const inspections = useQualityInspectionsQuery(projectId, { lotId }).data ?? []
  const lines = receiptChecklist(standards, itemId, inspections)
  if (lines.length === 0) return null
  const counts = checklistCounts(lines)
  const attention = counts.requiredMissing > 0 || counts.failed > 0
  return (
    <section aria-label={t('Receipt checklist')} className="q-checklist">
      <h4 className="ui-mb4">{t('Receipt checks')}</h4>
      <p role="status" className="ui-mb6 ui-small" style={{ color: attention ? 'var(--warning)' : '#166534' }}>
        {checklistSummary(counts)}
      </p>
      <table aria-label={t('Receipt checks for this LOT')} data-width="full" data-size="caption">
        <thead>
          <tr className="ui-left"><th>{t('Check')}</th><th>{t('Limits')}</th><th>{t('Required')}</th><th>{t('Result')}</th></tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.standardId}>
              <td>{line.inspectionType}{line.stage === 'any' ? ` (${t('any stage')})` : ''}</td>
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
