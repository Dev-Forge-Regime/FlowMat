import { useWorkOrderWasteEstimateQuery } from '../../../entities/production/api/useWorkOrderWasteEstimate'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from './runDisplay'
import { t } from '../../../shared/i18n/t'

/**
 * What the waste still to come from this work order should cost to dispose of, at today's disposal costs
 * (docs/domain/bom-by-products.md WD9). Shown only when the BOM gives off waste; never added to material cost.
 */
export function WorkOrderWasteEstimate({ workOrderId }: { workOrderId: string }) {
  const query = useWorkOrderWasteEstimateQuery(workOrderId)
  const value = query.data && Array.isArray(query.data.lines) ? query.data : undefined
  if (!query.isError && !value?.lines.length) return null
  return <section aria-label={t('Waste disposal estimate')} className="ui-order-part">
    <strong>{t('Waste disposal (estimate)')}</strong>
    {query.isError && <p role="alert">{errorMessage(query.error, t('Could not estimate the waste disposal cost.'))}</p>}
    {value && value.lines.length > 0 && <>
      <p className="inspector-hint ui-close-line">
        {t('For the {quantity} still to make, at today\'s disposal costs. Not added to material cost.', { quantity: formatQty(value.quantity ?? 0) })}
      </p>
      <ul className="ui-list">
        {value.lines.map((line) => <li key={line.itemId}>
          {line.itemCode}: {line.quantity == null ? t('unknown quantity') : `${formatQty(line.quantity)} ${line.unit ?? ''}`}
          {' · '}{line.cost == null ? (line.unitDisposalCost == null ? t('no disposal cost') : t('unknown cost')) : formatQty(line.cost)}
        </li>)}
      </ul>
      <p className="ui-close-line">{value.costComplete ? t('Estimated disposal cost') : t('Known estimate subtotal')}: {formatQty(value.disposalCost)}</p>
      {!value.costComplete && <p className="inspector-hint ui-flush">{t('Some waste has no disposal cost or unit; set it on the item.')}</p>}
    </>}
  </section>
}
