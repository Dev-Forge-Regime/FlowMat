import { dateLocale } from '../../../shared/lib/dateLocale'
import { useInventoryCountHistoryQuery } from '../../../entities/inventory/api/useInventoryCount'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { t } from '../../../shared/i18n/t'

function signed(value: number): string {
  return value > 0 ? `+${formatQty(value)}` : formatQty(value)
}

function tone(value: number): string | undefined {
  return value < 0 ? 'var(--danger)' : value > 0 ? 'var(--success)' : undefined
}

/**
 * Past counts, newest first (docs/domain/stock-count.md "실사 이력"): when, by whom, what they changed and what that is
 * worth at today's unit costs and at those of the count's own time (CH1-CH4). Open one to see its records. Records counted
 * without a difference are not listed.
 */
export function CountHistory({ projectId }: { projectId: string }) {
  const historyQuery = useInventoryCountHistoryQuery(projectId)
  const counts = historyQuery.data ?? []

  return (
    <section aria-label={t('Past counts')} className="ui-mt24">
      <h2 className="ui-as-h4 ui-mb6">{t('Past counts')}</h2>
      {historyQuery.isError && (
        <p className="ui-danger ui-caption">{errorMessage(historyQuery.error, 'Failed to load past counts.')}</p>
      )}
      {historyQuery.data && counts.length === 0 && <p className="inspector-hint">{t('No count has changed any stock yet.')}</p>}
      {counts.map((count) => (
        <details key={count.countId} className="ui-log-entry">
          <summary className="ui-click">
            {new Date(count.countedAt).toLocaleString(dateLocale())} · {count.countedBy ?? '?'} · {t(count.adjusted === 1 ? '{count} record changed' : '{count} records changed', { count: count.adjusted })} <span className="ui-success">+{formatQty(count.increase)}</span> /{' '}
            <span className="ui-danger">-{formatQty(count.decrease)}</span> · {t('value today')}{' '}
            <strong style={{ color: tone(count.valueChange) }}>{signed(count.valueChange)}</strong>
            {!count.valueComplete && <span className="ui-meta--faint"> {t('(some items have no unit cost)')}</span>}
            {count.valueAtCount != null && (
              <>
                {' ' + t('· at the count') + ' '}
                <strong style={{ color: tone(count.valueAtCount) }}>{signed(count.valueAtCount)}</strong>
                {count.valueAtCountEstimated && <span className="ui-meta--faint"> {t('(estimated)')}</span>}
                {count.valueAtCountComplete === false && <span className="ui-meta--faint"> {t('(some items had no unit cost then)')}</span>}
              </>
            )}
            {count.note && <span className="ui-dim"> · {count.note}</span>}
          </summary>
          <table aria-label={t('Counted lines')} data-width="full" data-size="caption" data-gap="above-snug">
            <tbody>
              {count.lines.map((line) => (
                <tr key={line.inventoryId} className="ui-row">
                  <td className="ui-cell--snug">
                    <code>{line.itemCode}</code> {line.itemName}
                  </td>
                  <td className="ui-cell--snug">{line.location ?? '-'}</td>
                  <td className="ui-cell--snug">{line.lotNo ?? '-'}</td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text" style={{ color: line.difference < 0 ? 'var(--danger)' : 'var(--success)' }}>
                    {signed(line.difference)} {line.unit ?? ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </section>
  )
}
