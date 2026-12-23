import { useMemo, useState } from 'react'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useStockSnapshotQuery } from '../../../entities/inventory/api/useStockSnapshot'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { endOfDay, snapshotCsv, totalsByItem, totalsByItemGroup, totalsByLocation } from '../model/snapshotModel'
import { t } from '../../../shared/i18n/t'

function today(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * Stock as it stood when a day closed (docs/domain/stock-ledger.md), for period-end counts and values. Built from the
 * ledger: each record shows what its last movement up to then left. Values use today's unit costs.
 */
export function StockSnapshotPanel({ projectId }: { projectId: string }) {
  const [date, setDate] = useState(today())
  const [group, setGroup] = useState<'item' | 'itemGroup' | 'location' | 'record'>('item')
  const items = useItemsQuery(projectId).data
  const groupOf = useMemo(() => {
    const groups = new Map((items ?? []).map((item) => [item.itemId, item.details?.itemGroup ?? null]))
    return (itemId: string) => groups.get(itemId) ?? null
  }, [items])
  const at = date ? endOfDay(date) : null
  const snapshotQuery = useStockSnapshotQuery(projectId, at)
  const snapshot = snapshotQuery.data
  const totals = snapshot ? totalsByItem(snapshot.rows) : []

  function download() {
    if (!snapshot) return
    const url = URL.createObjectURL(new Blob([snapshotCsv(snapshot.rows)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `stock-on-${date}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section aria-label={t('Stock on a date')} className="ui-stack--12">
      <div className="ui-toolbar-end ui-toolbar-end--roomy ui-caption">
        <label className="ui-field">
          <span>{t('Stock at the end of')}</span>
          <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="ui-field">
          <span>{t('Group by')}</span>
          <select value={group} onChange={(e) => setGroup(e.target.value as typeof group)}>
            <option value="item">{t('item')}</option>
            <option value="itemGroup">{t('item group')}</option>
            <option value="location">{t('location')}</option>
            <option value="record">{t('record')}</option>
          </select>
        </label>
        <button type="button" disabled={!snapshot || snapshot.rows.length === 0} onClick={download}>
          {t('Download CSV')}
        </button>
        <span className="inspector-hint">{t('Rebuilt from the stock ledger; values use today\'s unit costs.')}</span>
      </div>

      {snapshotQuery.isError && (
        <p className="ui-danger ui-caption">{errorMessage(snapshotQuery.error, 'Failed to rebuild the stock.')}</p>
      )}
      {snapshot && (
        <p aria-label={t('Stock on a date summary')} className="ui-flush ui-small">
          {t('{records} of {items}', {
            records: t(snapshot.rows.length === 1 ? '{count} record' : '{count} records', { count: snapshot.rows.length }),
            items: t(totals.length === 1 ? '{count} item' : '{count} items', { count: totals.length }),
          })} · {t('value')} <strong>{formatQty(snapshot.totalValue)}</strong>
          {snapshot.valueComplete ? '' : ` ${t('(items without a unit cost left out)')}`}
        </p>
      )}
      {snapshot && snapshot.rows.length === 0 && <p className="inspector-hint">{t('There was no stock at that time.')}</p>}

      {snapshot && snapshot.rows.length > 0 && group === 'item' && (
        <table aria-label={t('Stock per item')} data-width="full">
          <thead>
            <tr>
              <th className="ui-cell inv-col-rule ui-left">{t('Item')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Records')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('On hand')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Reserved')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Value')}</th>
            </tr>
          </thead>
          <tbody>
            {totals.map((total) => (
              <tr key={total.itemId} className="ui-row">
                <td className="ui-cell">
                  <code>{total.itemCode}</code> {total.itemName}
                </td>
                <td className="ui-cell ui-right ui-nowrap-text">{total.records}</td>
                <td className="ui-cell ui-right ui-nowrap-text">
                  {formatQty(total.quantity)} {total.unit ?? ''}
                </td>
                <td className="ui-cell ui-right ui-nowrap-text">{total.reservedQuantity ? formatQty(total.reservedQuantity) : '-'}</td>
                <td className="ui-cell ui-right ui-nowrap-text" style={{ opacity: total.value === null ? 0.5 : 1 }}>
                  {total.value === null ? t('no cost') : formatQty(total.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {snapshot && snapshot.rows.length > 0 && group === 'itemGroup' && (
        <table aria-label={t('Stock per item group')} data-width="full">
          <thead>
            <tr>
              <th className="ui-cell inv-col-rule ui-left">{t('Item group')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Records')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Items')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Value')}</th>
            </tr>
          </thead>
          <tbody>
            {totalsByItemGroup(snapshot.rows, groupOf).map((total) => (
              <tr key={total.group ?? ''} className="ui-row">
                <td className="ui-cell">{total.group ?? <span className="ui-meta--faint">{t('no group')}</span>}</td>
                <td className="ui-cell ui-right ui-nowrap-text">{total.records}</td>
                <td className="ui-cell ui-right ui-nowrap-text">{total.items}</td>
                <td className="ui-cell ui-right ui-nowrap-text" title={total.uncosted ? t('{uncosted} record(s) without a unit cost left out', { uncosted: total.uncosted }) : undefined}>
                  {formatQty(total.value)}
                  {total.uncosted > 0 && <span className="ui-meta--faint"> +{total.uncosted} {t('no cost')}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {snapshot && snapshot.rows.length > 0 && group === 'location' && (
        <table aria-label={t('Stock per location')} data-width="full">
          <thead>
            <tr>
              <th className="ui-cell inv-col-rule ui-left">{t('Location')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Records')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Items')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Value')}</th>
            </tr>
          </thead>
          <tbody>
            {totalsByLocation(snapshot.rows).map((total) => (
              <tr key={total.location ?? ''} className="ui-row">
                <td className="ui-cell">{total.location ?? <span className="ui-meta--faint">{t('no location')}</span>}</td>
                <td className="ui-cell ui-right ui-nowrap-text">{total.records}</td>
                <td className="ui-cell ui-right ui-nowrap-text">{total.items}</td>
                <td className="ui-cell ui-right ui-nowrap-text" title={total.uncosted ? t('{uncosted} record(s) without a unit cost left out', { uncosted: total.uncosted }) : undefined}>
                  {formatQty(total.value)}
                  {total.uncosted > 0 && <span className="ui-meta--faint"> +{total.uncosted} {t('no cost')}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {snapshot && snapshot.rows.length > 0 && group === 'record' && (
        <table aria-label={t('Stock per record')} data-width="full">
          <thead>
            <tr>
              <th className="ui-cell inv-col-rule ui-left">{t('Item')}</th>
              <th className="ui-cell inv-col-rule ui-left">{t('Location')}</th>
              <th className="ui-cell inv-col-rule ui-left">{t('LOT')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('On hand')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Reserved')}</th>
              <th className="ui-cell inv-col-rule ui-right">{t('Value')}</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.rows.map((row) => (
              <tr key={row.inventoryId} className="ui-row">
                <td className="ui-cell">
                  <code>{row.itemCode}</code> {row.itemName}
                </td>
                <td className="ui-cell">{row.location ?? '-'}</td>
                <td className="ui-cell">{row.lotNo ?? '-'}</td>
                <td className="ui-cell ui-right ui-nowrap-text" title={row.fromLedger ? undefined : t('Never moved: the quantity it was created with')}>
                  {formatQty(row.quantity)} {row.unit ?? ''}
                </td>
                <td className="ui-cell ui-right ui-nowrap-text">{row.reservedQuantity ? formatQty(row.reservedQuantity) : '-'}</td>
                <td className="ui-cell ui-right ui-nowrap-text" style={{ opacity: row.value === null ? 0.5 : 1 }}>
                  {row.value === null ? t('no cost') : formatQty(row.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
