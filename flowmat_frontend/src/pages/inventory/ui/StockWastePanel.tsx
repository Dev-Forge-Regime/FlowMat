import { useState } from 'react'
import { useStockWasteQuery } from '../../../entities/inventory/api/useStockWaste'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { wasteCsv } from '../model/wasteModel'
import { t } from '../../../shared/i18n/t'

const PERIODS = [30, 90, 365] as const

/**
 * Stock lost in the last days, by why (docs/domain/stock-analysis.md "폐기·손실"): written off as expired, scrapped from
 * a defect, or missing at a stock count. Reversed movements are left out; values use today's unit costs.
 */
export function StockWastePanel({ projectId }: { projectId: string }) {
  const [days, setDays] = useState<number>(30)
  const wasteQuery = useStockWasteQuery(projectId, days)
  const waste = wasteQuery.data

  function download() {
    if (!waste) return
    const url = URL.createObjectURL(new Blob([wasteCsv(waste.lines)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `waste-${days}d-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section aria-label={t('Waste')} className="ui-callout ui-small">
      <div className="ui-wrap-row ui-wrap-row--baseline">
        <strong>{t('Waste')}</strong>
        <select aria-label={t('Waste period')} value={days} onChange={(e) => setDays(Number(e.target.value))} data-size="caption">
          {PERIODS.map((period) => <option key={period} value={period}>{t('last {count} days', { count: period })}</option>)}
        </select>
        {waste && (
          <span aria-label={t('Waste value')}>
            {t('value')} <strong>{formatQty(waste.value)}</strong> · {t('expired {value}', { value: formatQty(waste.expiredValue) })} · {t('defects {value}', { value: formatQty(waste.defectValue) })} · {t('count losses {value}', { value: formatQty(waste.countLossValue) })}
            {waste.valueComplete ? '' : ` ${t('(items without a unit cost left out)')}`}
          </span>
        )}
        <button type="button" data-act="trail" disabled={!waste || waste.lines.length === 0} onClick={download}>
          {t('Download CSV')}
        </button>
      </div>
      {wasteQuery.isError && <p className="ui-danger ui-caption">{errorMessage(wasteQuery.error, 'Failed to add up the waste.')}</p>}
      {waste && waste.lines.length === 0 && <p className="inspector-hint ui-follow--snug ui-mb0">{t('Nothing written off or lost in this period.')}</p>}
      {waste && waste.lines.length > 0 && (
        <table data-width="full" data-size="caption" data-gap="above-snug">
          <thead>
            <tr className="ui-row">
              <th className="ui-cell--snug">{t('Item')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Expired')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Defects')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Count losses')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Total')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Value')}</th>
            </tr>
          </thead>
          <tbody>
            {waste.lines.map((line) => (
              <tr key={line.itemId} className="ui-row">
                <td className="ui-cell--snug">{line.itemCode ?? line.itemId} · {line.itemName ?? ''}</td>
                <td className="ui-cell--snug ui-right ui-nowrap-text">{line.expired ? formatQty(line.expired) : '-'}</td>
                <td className="ui-cell--snug ui-right ui-nowrap-text">{line.defect ? formatQty(line.defect) : '-'}</td>
                <td className="ui-cell--snug ui-right ui-nowrap-text">{line.countLoss ? formatQty(line.countLoss) : '-'}</td>
                <td className="ui-cell--snug ui-right ui-nowrap-text ui-strong">{formatQty(line.total)} {line.unit ?? ''}</td>
                <td className="ui-cell--snug ui-right ui-nowrap-text">{formatQty(line.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
