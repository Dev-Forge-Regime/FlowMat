import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState } from 'react'
import { useStockAlertsQuery } from '../../../entities/inventory/api/useStockAlerts'
import { useStorageLocationsQuery } from '../../../entities/inventory/api/useStorageLocations'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { StockAlertDto } from '../../../shared/types/api'
import { codesWithin } from '../model/locationModel'
import { alertsWithin, describeAlert, orderAlerts } from '../model/stockAlertModel'
import { t, nameOf } from '../../../shared/i18n/t'

const SEVERITY_STYLE: Record<StockAlertDto['severity'], { fg: string; bg: string }> = {
  critical: { fg: 'var(--danger)', bg: '#fee2e2' },
  warning: { fg: 'var(--warning)', bg: '#fef3c7' },
  info: { fg: '#1e40af', bg: '#dbeafe' },
}

/**
 * Open stock alerts above the stock table (docs/domain/stock-alert.md). They close by themselves once the stock is back
 * inside its thresholds; "History" shows the closed ones too. The one-line header stays when nothing is open, so the
 * history can still be reached.
 */
export function StockAlerts({ projectId, onShowRow }: { projectId: string; onShowRow: (inventoryId: string) => void }) {
  const [history, setHistory] = useState(false)
  const alertsQuery = useStockAlertsQuery(projectId, !history)
  // One listed place and the places inside it, such as a warehouse (docs/domain/storage-location.md).
  const locations = useStorageLocationsQuery(projectId).data ?? []
  const [place, setPlace] = useState('')
  const placeCode = locations.find((one) => one.locationId === place)?.locationCode ?? null
  const alerts = alertsWithin(orderAlerts(alertsQuery.data ?? []), placeCode ? codesWithin(locations, place) : null)
  const at = placeCode ? ` ${t('at {place}', { place: placeCode })}` : ''

  if (alertsQuery.isError) {
    return <p className="ui-danger ui-caption">{errorMessage(alertsQuery.error, t('Failed to load stock alerts.'))}</p>
  }
  const title = history
    ? `${t('Stock alert history')}${at}`
    : alerts.length === 0
      ? `${t('No open stock alerts')}${at}`
      : `${t(alerts.length === 1 ? '{count} stock alert' : '{count} stock alerts', { count: alerts.length })}${at}`

  return (
    <section aria-label={t('Stock alerts')} className="ui-callout">
      <div className="ui-title-row">
        <strong className="ui-small" style={{ opacity: !history && alerts.length === 0 ? 0.6 : 1 }}>{title}</strong>
        <span className="ui-tools">
          {locations.length > 0 && (
            <select aria-label={t('Alerts at place')} value={place} onChange={(e) => setPlace(e.target.value)} data-size="tiny">
              <option value="">{t('all places')}</option>
              {locations.map((one) => (
                <option key={one.locationId} value={one.locationId}>
                  {one.path}
                </option>
              ))}
            </select>
          )}
          <button type="button" data-act="tiny" aria-pressed={history} onClick={() => setHistory((h) => !h)}>
            {history ? t('Open only') : t('History')}
          </button>
        </span>
      </div>
      {history && alerts.length === 0 && <p className="inspector-hint">{t('No alerts yet.')}</p>}
      <ul className="ui-alert-list">
        {alerts.map((alert) => {
          const style = SEVERITY_STYLE[alert.severity] ?? SEVERITY_STYLE.warning
          return (
            <li
              key={alert.stockAlertId}
              aria-label={t('{alertType} stock {itemId}', { alertType: nameOf('stockAlert', alert.alertType), itemId: alert.itemCode ?? alert.itemId })}
              className="ui-wrap-row"
              style={{ opacity: alert.resolved ? 0.6 : 1 }}
            >
              <span style={{ background: style.bg, color: style.fg, borderRadius: 999, padding: '1px 8px', fontWeight: 600 }}>
                {alert.resolved ? t('closed') : nameOf('alertSeverity', alert.severity)}
              </span>
              <span className="ui-field--grow">{describeAlert(alert, formatQty)}</span>
              <span className="ui-meta--faint">{new Date(alert.triggeredAt).toLocaleString(dateLocale())}</span>
              <button type="button" data-act="tiny" onClick={() => onShowRow(alert.inventoryId)}>
                {t('Movements')}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
