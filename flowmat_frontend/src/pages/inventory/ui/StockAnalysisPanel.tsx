import { useFirstRows } from '../../../shared/ui/firstRows'
import { MoreDrawn } from '../../../shared/ui/MoreDrawn'
import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState } from 'react'
import { useStockAnalysisQuery } from '../../../entities/inventory/api/useStockAnalysis'
import { useStorageLocationsQuery } from '../../../entities/inventory/api/useStorageLocations'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import {
  ANALYSIS_SORTS,
  ANALYSIS_WINDOWS,
  analysisTotals,
  coverLabel,
  filterIdle,
  idleLabel,
  sortAnalysis,
  type AnalysisSort,
} from '../model/stockAnalysisModel'
import { t } from '../../../shared/i18n/t'

const IDLE_FILTERS = [0, 30, 60, 90] as const

/** A sentence with its {count} in bold, wherever the language puts the number. */
function counted(text: string, count: number, color?: string) {
  const [before, after = ''] = text.split('{count}')
  return <>{before}<strong style={{ color }}>{count}</strong>{after}</>
}

/**
 * How stock moves (docs/domain/stock-analysis.md): what each item used over a window, how long its usable stock lasts
 * at that rate, and how long it has sat idle. Use is issues and production inputs, not transfers or adjustments.
 */
export function StockAnalysisPanel({ projectId }: { projectId: string }) {
  const [days, setDays] = useState(30)
  const [sort, setSort] = useState<AnalysisSort>('idle')
  const [minIdle, setMinIdle] = useState(0)
  // One listed place and the places inside it, or everywhere (docs/domain/stock-analysis.md A5).
  const [place, setPlace] = useState('')
  const places = useStorageLocationsQuery(projectId).data ?? []
  const analysisQuery = useStockAnalysisQuery(projectId, days, true, place || null)
  const lines = analysisQuery.data?.lines ?? []
  const shown = sortAnalysis(filterIdle(lines, minIdle), sort)
  const drawn = useFirstRows(shown)
  const totals = analysisTotals(lines, Math.max(minIdle, 30))

  return (
    <div className="ui-report">
      <div className="ui-toolbar-end ui-toolbar-end--roomy">
        <label className="ui-field ui-caption">
          <span>{t('Use over')}</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {ANALYSIS_WINDOWS.map((value) => (
              <option key={value} value={value}>
                {t('last {count} days', { count: value })}
              </option>
            ))}
          </select>
        </label>
        <label className="ui-field ui-caption">
          <span>{t('Sort')}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as AnalysisSort)}>
            {ANALYSIS_SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="ui-field ui-caption">
          <span>{t('Show')}</span>
          <select value={minIdle} onChange={(e) => setMinIdle(Number(e.target.value))}>
            {IDLE_FILTERS.map((value) => (
              <option key={value} value={value}>
                {value === 0 ? t('all items') : t('idle {value}+ days', { value })}
              </option>
            ))}
          </select>
        </label>
        {places.length > 0 && (
          <label className="ui-field ui-caption">
            <span>{t('Place')}</span>
            <select aria-label={t('Place')} value={place} onChange={(e) => setPlace(e.target.value)}>
              <option value="">{t('all places')}</option>
              {places.map((one) => (
                <option key={one.locationId} value={one.locationCode}>
                  {one.path}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="inspector-hint">
          {t('Use counts issues and production inputs; transfers and adjustments are not use.')}
          {place && ` ${t('Only stock at {place} and the places inside it.', { place })}`}
        </span>
      </div>

      {analysisQuery.isError && (
        <p className="ui-danger ui-caption">{errorMessage(analysisQuery.error, t('Failed to analyse stock.'))}</p>
      )}
      {analysisQuery.data && (
        <p aria-label={t('Stock analysis summary')} className="ui-flush ui-small">
          {counted(t(totals.idleItems === 1 ? '{count} item idle {days}+ days' : '{count} items idle {days}+ days', { days: Math.max(minIdle, 30) }), totals.idleItems)}
          {totals.idleItems > 0 && (
            <>
              {' '}{t('holding')} <strong>{formatQty(totals.idleValue)}</strong>
              {totals.idleUncosted > 0 ? ` (+${t('{count} without a unit cost', { count: totals.idleUncosted })})` : ''}
            </>
          )}
          {' · '}
          {counted(t(totals.shortCover === 1 ? '{count} runs out before a new order would arrive' : '{count} run out before a new order would arrive'),
            totals.shortCover, totals.shortCover > 0 ? 'var(--warning)' : undefined)}
          {' · '}
          {counted(t(totals.classA === 1 ? '{count} class A item (most of the value used)' : '{count} class A items (most of the value used)'), totals.classA)}
        </p>
      )}
      {analysisQuery.data && shown.length === 0 && (
        <p className="inspector-hint">{lines.length === 0 ? t('No stock and no use yet.') : t('No item has been idle that long.')}</p>
      )}
      {shown.length > 0 && (
        <table aria-label={t('Stock analysis')} data-width="full">
          <thead>
            <tr>
              <th className="ui-cell inv-col-rule">{t('Item')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('On hand')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Usable')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Used ({days} d)', { days })}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Per day')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Lasts')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Idle')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Value')}</th>
              <th className="ui-cell inv-col-rule ui-center" title={t('By value used in the period: A makes up the first 80%, B the next 15%, C the rest')}>
                {t('Class')}
              </th>
            </tr>
          </thead>
          <tbody>
            {drawn.rows.map((line) => {
              const unit = line.unit ? ` ${line.unit}` : ''
              return (
                <tr key={line.itemId} className="ui-row">
                  <td className="ui-cell">
                    <code>{line.itemCode}</code>
                    {line.itemName ? ` ${line.itemName}` : ''}
                  </td>
                  <td className="ui-cell ui-right ui-nowrap-text">{formatQty(line.onHandQuantity)}{unit}</td>
                  <td className="ui-cell ui-right ui-nowrap-text">{formatQty(line.usableQuantity)}{unit}</td>
                  <td className="ui-cell ui-right ui-nowrap-text">{formatQty(line.consumedQuantity)}{unit}</td>
                  <td className="ui-cell ui-right ui-nowrap-text">{line.consumedQuantity > 0 ? `${formatQty(line.averageDailyConsumption)}${unit}` : '-'}</td>
                  <td
                    className="ui-cell ui-right ui-nowrap-text" style={{ color: line.coverBelowLeadTime ? 'var(--warning)' : undefined, fontWeight: line.coverBelowLeadTime ? 600 : 400 }}
                    title={
                      line.coverBelowLeadTime
                        ? t('Runs out before a new order would arrive (lead time {leadTimeDays} days).', { leadTimeDays: line.leadTimeDays ?? 0 })
                        : undefined
                    }
                  >
                    {coverLabel(line)}
                  </td>
                  <td
                    className="ui-cell ui-right ui-nowrap-text"
                    title={
                      line.lastConsumedAt
                        ? t('Last used {lastConsumedAt}', { lastConsumedAt: new Date(line.lastConsumedAt).toLocaleString(dateLocale()) })
                        : line.lastReceivedAt
                          ? t('Never used; last received {lastReceivedAt}', { lastReceivedAt: new Date(line.lastReceivedAt).toLocaleString(dateLocale()) })
                          : undefined
                    }
                  >
                    {idleLabel(line.idleDays)}
                  </td>
                  <td className="ui-cell ui-right ui-nowrap-text" style={{ opacity: line.stockValue === null ? 0.5 : 1 }}>
                    {line.stockValue === null ? t('no cost') : formatQty(line.stockValue)}
                  </td>
                  <td
                    className="ui-cell ui-center" style={{ fontWeight: line.abcClass === 'A' ? 700 : 400 }}
                    title={line.consumedValue === null ? t('No unit cost') : t('Value used: {consumedValue}', { consumedValue: formatQty(line.consumedValue) })}
                  >
                    {line.abcClass ?? '-'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <MoreDrawn list={drawn} />
    </div>
  )
}
