import { useMemo, useState } from 'react'
import { useStockSnapshotsQuery } from '../../../entities/inventory/api/useStockSnapshot'
import { formatQty } from '../../../shared/lib/formatQty'
import { trendMoments, withChanges } from '../model/valueTrendModel'
import { t } from '../../../shared/i18n/t'

const MONTHS = 6

/**
 * Stock value at the end of each of the last six months and today, rebuilt from the ledger like "Stock on a date".
 * Values use today's unit costs, so the trend shows quantities moving, not price changes. Loaded only when opened.
 */
export function StockValueTrend({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)
  const moments = useMemo(() => trendMoments(MONTHS), [])
  const queries = useStockSnapshotsQuery(projectId, open ? moments.map((moment) => moment.at) : [])
  const rows = withChanges(queries.map((query) => query.data?.totalValue ?? null))
  const incomplete = queries.some((query) => query.data && !query.data.valueComplete)

  return (
    <details
      aria-label={t('Stock value trend')}
      className="ui-group ui-small"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="ui-click">{t('Stock value by month')}</summary>
      {open && (
        <table aria-label={t('Stock value by month')} data-size="caption" data-gap="above-snug">
          <thead>
            <tr className="ui-row">
              <th className="ui-cell--snug">{t('End of')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Value')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Change')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Records')}</th>
            </tr>
          </thead>
          <tbody>
            {moments.map((moment, index) => {
              const query = queries[index]
              const value = rows[index]?.value ?? null
              const change = rows[index]?.change ?? null
              return (
                <tr key={moment.at} className="ui-row">
                  <td className="ui-cell--snug">{moment.label}</td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text">{query?.isError ? t('failed') : value === null ? '…' : formatQty(value)}</td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text" style={{ color: change === null || change === 0 ? undefined : change < 0 ? 'var(--danger)' : 'var(--success)' }}>
                    {change === null ? '' : `${change > 0 ? '+' : ''}${formatQty(change)}`}
                  </td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text">{query?.data ? query.data.rows.length : ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {open && (
        <p className="inspector-hint ui-under">
          {t('At today\'s unit costs')}{incomplete ? `; ${t('items without a unit cost are left out')}` : ''}.
        </p>
      )}
    </details>
  )
}
