import { usePlanSuggestionsQuery } from '../../../entities/sales/api/useOrderPlan'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'

/**
 * The lines of confirmed orders that still need production once their work orders and the free stock are counted, earliest due
 * first (docs/architecture/adr/ADR-065-order-plan-suggestions.md). Nothing is planned from here: opening the order plans its line.
 */
export function PlanSuggestionsPanel({ projectId, onOpen }: { projectId: string; onOpen: (salesOrderId: string) => void }) {
  const query = usePlanSuggestionsQuery(projectId)
  const toPlan = (query.data ?? []).filter((line) => line.toPlan > 0)
  if (query.isPending || (query.isSuccess && toPlan.length === 0)) return null
  return <section aria-label={t('Lines to plan')} className="ui-stack--snug ui-form--spaced">
    <h2 className="ui-panel-title">{t('Lines to plan')}</h2>
    {query.isError && <p role="alert">{errorMessage(query.error, t('Could not work out what is left to plan.'))}</p>}
    {toPlan.length > 0 && <>
      <p className="inspector-hint ui-flush">
        {t('Confirmed orders whose work orders and free stock do not cover them, earliest due first.')}</p>
      <table aria-label={t('Lines to plan')} data-width="full" data-align="left">
        <thead><tr>
          <th>{t('Number')}</th><th>{t('Customer')}</th><th>{t('Due date')}</th><th>{t('Item')}</th><th className="num">{t('Left to ship')}</th>
          <th className="num">{t('To plan')}</th><th><span className="sr-only">{t('Row actions')}</span></th>
        </tr></thead>
        <tbody>{toPlan.map((line) => <tr key={line.lineId}>
          <td>{line.orderNumber} · {line.lineNo}</td>
          <td>{line.partnerName}</td>
          <td>{line.dueDate ?? '—'}</td>
          <td>{line.itemCode} · {line.itemName}</td>
          <td className="num">{formatQty(line.leftToShip)} {line.unitCode ?? ''}</td>
          <td className="num"><strong>{formatQty(line.toPlan)}</strong></td>
          <td><button type="button" aria-label={t('Plan {number} line {n}', { number: line.orderNumber, n: line.lineNo })}
            onClick={() => onOpen(line.salesOrderId)}>{t('Plan')}</button></td>
        </tr>)}</tbody>
      </table>
    </>}
  </section>
}
