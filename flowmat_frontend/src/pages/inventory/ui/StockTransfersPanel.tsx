import { useState } from 'react'
import { useStockTransfersQuery } from '../../../entities/inventory/api/useStockTransfers'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { placeTraffic, routeItemsText, routeText } from '../model/transferAnalysisModel'
import { t } from '../../../shared/i18n/t'

const PERIODS = [30, 90, 365] as const
const cell = { padding: '4px 6px' } as const
const num = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' } as const

/**
 * Stock moved between places in the last days (docs/domain/stock-analysis.md "위치 간 이동"), per route with the items
 * moved along it, and the places handled most. Every transfer counts, warehouse tasks included. Loaded only when opened.
 */
export function StockTransfersPanel({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState<number>(30)
  const query = useStockTransfersQuery(open ? projectId : '', days)
  const transfers = query.data
  const busiest = transfers ? placeTraffic(transfers.routes).slice(0, 3) : []

  return (
    <details
      aria-label={t('Moves between places')}
      className="ui-group ui-small"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="ui-click">{t('Moves between places')}</summary>
      {open && (
        <div className="ui-follow--snug">
          <select aria-label={t('Moves period')} value={days} onChange={(e) => setDays(Number(e.target.value))} data-size="caption">
            {PERIODS.map((period) => <option key={period} value={period}>{t('last {count} days', { count: period })}</option>)}
          </select>
          {query.isError && <p className="ui-danger ui-caption">{errorMessage(query.error, 'Failed to add up the moves.')}</p>}
          {transfers && transfers.routes.length === 0 && (
            <p className="inspector-hint ui-follow--snug ui-mb0">{t('No stock moved between places in this period.')}</p>
          )}
          {busiest.length > 0 && (
            <p aria-label={t('Busiest places')} className="ui-follow--snug ui-mb0">
              {t('Busiest: {places}', { places: busiest.map((place) => t('{place} {out} out · {in} in', { place: place.place ?? t('no place'), out: place.out, in: place.in })).join('; ') })}
            </p>
          )}
          {transfers && transfers.routes.length > 0 && (
            <table aria-label={t('Moves by route')} data-width="full" data-size="caption" data-gap="above-snug">
              <thead>
                <tr className="ui-row">
                  <th style={cell}>{t('Route')}</th>
                  <th style={num}>{t('Moves')}</th>
                  <th style={cell}>{t('Items')}</th>
                </tr>
              </thead>
              <tbody>
                {transfers.routes.map((route) => (
                  <tr key={routeText(route)} className="ui-row">
                    <td style={cell}>{routeText(route)}</td>
                    <td style={num}>{route.moves}</td>
                    <td style={cell} className="ui-secondary">{routeItemsText(route)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </details>
  )
}
