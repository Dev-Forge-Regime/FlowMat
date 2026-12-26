import { useState } from 'react'
import { useStockMovementSummaryQuery } from '../../../entities/inventory/api/useStockMovementSummary'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { defaultPeriod, movementSummaryCsv, periodBounds } from '../model/movementSummaryModel'
import { nameOf, t } from '../../../shared/i18n/t'

/** A number, or a dash for zero so the movements that happened stand out. */
function qty(value: number): string {
  return value === 0 ? '-' : formatQty(value)
}

/**
 * Each item's stock over a period (docs/domain/stock-ledger.md): opening, what came in and went out by kind, closing.
 * Opening + in − out + moved + corrected = closing, from the same ledger as the movement list.
 */
export function StockMovementSummaryPanel({ projectId }: { projectId: string }) {
  const [dates, setDates] = useState(defaultPeriod())
  const period = periodBounds(dates.fromDate, dates.toDate)
  const summaryQuery = useStockMovementSummaryQuery(projectId, period)
  const lines = summaryQuery.data?.lines ?? []
  const unexplained = lines.filter((line) => line.unexplained !== 0)

  function download() {
    const url = URL.createObjectURL(new Blob([movementSummaryCsv(lines)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `stock-summary-${dates.fromDate}-to-${dates.toDate}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section aria-label={t('Stock summary by item')} className="ui-stack--12">
      <div className="ui-toolbar-end ui-toolbar-end--roomy ui-caption">
        <label className="ui-field">
          <span>{t('From date')}</span>
          <input type="date" value={dates.fromDate} onChange={(e) => setDates((d) => ({ ...d, fromDate: e.target.value }))} />
        </label>
        <label className="ui-field">
          <span>{t('To date')}</span>
          <input type="date" value={dates.toDate} onChange={(e) => setDates((d) => ({ ...d, toDate: e.target.value }))} />
        </label>
        <button type="button" disabled={lines.length === 0} onClick={download}>
          {t('Download CSV')}
        </button>
        <span className="inspector-hint">{t('Both days included. Opening + in − out ± moved and corrected = closing.')}</span>
      </div>
      {!period && <p className="ui-danger ui-caption ui-flush">{t('Pick a start day on or before the end day.')}</p>}
      {summaryQuery.isError && (
        <p className="ui-danger ui-caption">{errorMessage(summaryQuery.error, 'Failed to add up the period.')}</p>
      )}
      {summaryQuery.data && lines.length === 0 && <p className="inspector-hint">{t('No stock and no movements in this period.')}</p>}
      {unexplained.length > 0 && (
        <p role="note" className="ui-warning ui-caption ui-flush">
          {t(unexplained.length === 1 ? '{count} item changed outside the ledger (records from before it); its closing does not add up.' : '{count} items changed outside the ledger (records from before it); their closing does not add up.', { count: unexplained.length })}
        </p>
      )}
      {lines.length > 0 && (
        <table aria-label={t('Stock summary')} data-width="full">
          <thead>
            <tr>
              <th className="ui-cell inv-col-rule">{t('Item')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Opening')}</th>
              <th className="ui-cell inv-col-rule ui-right">{nameOf('stockMovement', 'Received')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Produced')}</th>
              <th className="ui-cell inv-col-rule ui-right">{nameOf('stockMovement', 'Issued')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Used')}</th>
              <th className="ui-cell inv-col-rule ui-right" title={t('Transfers in less transfers out')}>{t('Moved')}</th>
              <th className="ui-cell inv-col-rule ui-right" title={t('Adjustments and reversals')}>{t('Corrected')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Closing')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.itemId} className="ui-row">
                <td className="ui-cell">
                  <code>{line.itemCode}</code> {line.itemName}
                  {line.unit && <span className="ui-meta--faint"> ({line.unit})</span>}
                </td>
                <td className="ui-cell ui-right ui-nowrap-text">{qty(line.opening)}</td>
                <td className="ui-cell ui-right ui-nowrap-text" style={{ color: line.received ? 'var(--success)' : undefined }}>{qty(line.received)}</td>
                <td className="ui-cell ui-right ui-nowrap-text" style={{ color: line.produced ? 'var(--success)' : undefined }}>{qty(line.produced)}</td>
                <td className="ui-cell ui-right ui-nowrap-text" style={{ color: line.issued ? 'var(--danger)' : undefined }}>{qty(line.issued)}</td>
                <td className="ui-cell ui-right ui-nowrap-text" style={{ color: line.consumed ? 'var(--danger)' : undefined }}>{qty(line.consumed)}</td>
                <td className="ui-cell ui-right ui-nowrap-text">{qty(line.transferred)}</td>
                <td className="ui-cell ui-right ui-nowrap-text">{qty(line.corrected)}</td>
                <td className="ui-cell ui-right ui-nowrap-text ui-strong" title={line.unexplained ? t('Does not add up by {unexplained}', { unexplained: formatQty(line.unexplained) }) : undefined}>
                  {formatQty(line.closing)}
                  {line.unexplained !== 0 && <span className="ui-warning"> *</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
