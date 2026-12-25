import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState } from 'react'
import { usePlanActualQuery, usePlanConfirmationsQuery, type PlanActual } from '../../../entities/production/api/usePlanActuals'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { t } from '../../../shared/i18n/t'

interface Props {
  workflowId: string
  nameOf(processId: string): string
}

const amount = (value: number | null | undefined) => value == null ? '—' : String(Number(value.toFixed(4)))
const day = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function difference(percent: number | null, within: boolean | null) {
  if (percent == null) return '—'
  const text = `${percent > 0 ? '+' : ''}${percent}%`
  return within === false ? t('{difference} off', { difference: text }) : text
}

/**
 * The workflow's confirmed plans and, for the one chosen, plan against actual (docs/domain/plan-vs-actual.md): what the
 * finished runs used and how long their steps took, beside the plan for what they made. Outside the targets is marked off.
 */
export function PlanActuals({ workflowId, nameOf }: Props) {
  const confirmations = usePlanConfirmationsQuery(workflowId)
  const [workOrderId, setWorkOrderId] = useState<string | null>(null)
  const actual = usePlanActualQuery(workOrderId)
  const rows = confirmations.data ?? []
  if (rows.length === 0) return null

  return (
    <div role="group" aria-label={t('Confirmed plans')} className="ws-confirmed-plans">
      <strong>{t('Confirmed plans')}</strong>
      <ul className="ui-list ui-under">
        {rows.map((row) => (
          <li key={row.requestId}>
            {t('{quantity} on {day}', { quantity: amount(row.targetQuantity), day: day(row.confirmedAt) })}{' '}
            <button type="button" onClick={() => setWorkOrderId(row.workOrderId)} aria-pressed={workOrderId === row.workOrderId}>
              {t('Plan vs actual')}
            </button>
          </li>
        ))}
      </ul>
      {actual.isError && <p role="alert" className="ui-danger">{errorMessage(actual.error)}</p>}
      {actual.data && <Comparison data={actual.data} nameOf={nameOf} />}
    </div>
  )
}

function Comparison({ data, nameOf }: { data: PlanActual; nameOf(processId: string): string }) {
  return (
    <div role="group" aria-label={t('Plan vs actual')} className="ws-plan__comparison ui-follow--snug">
      <p className="ui-tight">
        {t('Made {made} of {target} in {runs} finished run(s).', { made: amount(data.output),
          target: `${amount(data.target)} ${data.targetUnit ?? ''}`.trim(), runs: data.finishedRuns })}
        {' '}{t('Targets: material within {material}%, time within {time}%.', { material: data.materialTolerancePercent, time: data.timeTolerancePercent })}
      </p>
      <table aria-label={t('Materials, plan vs actual')}>
        <thead><tr><th align="left">{t('Material')}</th><th align="right">{t('Planned')}</th><th align="right">{t('Used')}</th><th align="right">{t('Difference')}</th></tr></thead>
        <tbody>
          {data.materials.map((row) => (
            <tr key={row.itemId} aria-label={row.itemName} style={{ color: row.within === false ? 'var(--danger)' : undefined }}>
              <td>{row.itemName}</td>
              <td align="right">{amount(row.planned)} {row.unit ?? ''}</td>
              <td align="right">{amount(row.used)} {row.unit ?? ''}</td>
              <td align="right">{difference(row.variancePercent, row.within)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.steps.length > 0 && (
        <table aria-label={t('Steps, plan vs actual')}>
          <thead><tr><th align="left">{t('Step')}</th><th align="right">{t('Planned min')}</th><th align="right">{t('Actual min')}</th><th align="right">{t('Difference')}</th></tr></thead>
          <tbody>
            {data.steps.map((row) => (
              <tr key={row.processId} aria-label={row.processName ?? nameOf(row.processId)}
                style={{ color: row.within === false ? 'var(--danger)' : undefined }}>
                <td>{row.processName ?? nameOf(row.processId)}</td>
                <td align="right">{amount(row.planned)}</td>
                <td align="right">{amount(row.actual)}</td>
                <td align="right">{difference(row.variancePercent, row.within)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.notes.length > 0 && (
        <ul aria-label={t('Notes')} className="ui-list ui-follow--snug">
          {data.notes.map((note) => <li key={note}>{translateServerMessage(note)}</li>)}
        </ul>
      )}
    </div>
  )
}
