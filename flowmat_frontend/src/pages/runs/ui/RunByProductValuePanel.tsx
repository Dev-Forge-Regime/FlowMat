import { useRunByProductValueQuery } from '../../../entities/production/api/useRunCost'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { costBasisLabel } from '../model/costBasisModel'
import { formatQty } from './runDisplay'
import { t } from '../../../shared/i18n/t'

/** Recorded value is separate from material cost; waste disposal is not priced from Item.unitCost. */
export function RunByProductValuePanel({ runId }: { runId: string }) {
  const query = useRunByProductValueQuery(runId)
  const value = query.data
  if (!query.isError && !value?.lines?.length) return null
  return <section aria-label={t('By-product value')} className="ui-detail">
    <h4>{t('By-product value')}</h4>
    <p className="inspector-hint">{t('Displayed separately; material cost is not reduced.')}</p>
    {query.isError && <div><p role="alert">{errorMessage(query.error, t('Could not calculate by-product value.'))}</p>
      <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>{t('Retry value lookup')}</button></div>}
    {!query.isError && value?.lines?.length ? <>
      <p aria-label={t('By-product price basis')} className="inspector-hint">{costBasisLabel(value)}</p>
      <table data-width="full" data-size="caption">
        <thead><tr><th className="ui-left">{t('Item')}</th><th>{t('Recorded')}</th><th>{t('Value')}</th></tr></thead>
        <tbody>{value.lines.map((line) => <tr key={line.itemId}>
          <td>{line.itemCode}{line.itemName ? ` · ${line.itemName}` : ''}
            {line.costBasis === 'ESTIMATED' && <span> {t('· estimated price')}</span>}</td>
          <td className="ui-right">{line.quantity == null ? t('unknown quantity') : `${formatQty(line.quantity)} ${line.unit ?? ''}`}</td>
          <td className="ui-right">{line.value == null ? t('unknown value') : formatQty(line.value)}</td>
        </tr>)}</tbody>
      </table>
      <p>{value.valueComplete ? t('Total value') : t('Known value subtotal')}: {formatQty(value.byProductValue)}</p>
      {!value.valueComplete && <p className="inspector-hint">{t('Some by-products have no known price or compatible unit; their value is not included.')}</p>}
    </> : null}
  </section>
}
