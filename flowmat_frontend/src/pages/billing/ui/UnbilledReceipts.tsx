import { useUnbilledReceiptsQuery } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { EmptyState, LoadingState } from '../../../shared/ui/States'
import { won } from '../model/billingModel'

/**
 * Goods received that no supplier invoice covers yet, by supplier (docs/architecture/adr/ADR-101-unbilled-receipts.md). Shown
 * apart from what is owed: none of it is in a balance.
 */
export function UnbilledReceipts({ projectId }: { projectId: string }) {
  const query = useUnbilledReceiptsQuery(projectId)
  const rows = query.data ?? []
  return <section aria-label={t('Received with no invoice')} className="ui-scroller">
    <h2 className="ui-flush">{t('Received with no invoice')}</h2>
    <p className="inspector-hint">{t('Goods that arrived and are on no supplier invoice yet, at the order prices before tax. They are in no balance above.')}</p>
    {query.isPending && <LoadingState message={t('Loading...')} />}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && rows.length === 0 && <EmptyState message={t('Everything received is on an invoice.')} />}
    {rows.length > 0 && <table aria-label={t('Receipts with no invoice by supplier')} data-width="full" className="billing-unbilled" data-align="left">
      <thead><tr><th>{t('Supplier')}</th><th className="num">{t('Supply before tax')}</th><th>{t('Oldest arrival')}</th>
        <th>{t('Receipts')}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.partnerId ?? `name ${row.partnerName ?? ''}`}>
        <td>{row.partnerName ?? t('No supplier named')}</td>
        <td className="num">{won(row.supplyAmount)}{row.unpricedCount > 0
          && <div>{t('{count} with no price left out', { count: row.unpricedCount })}</div>}</td>
        <td className="ui-nowrap-text"><span className="billing-unbilled__label">{t('Oldest arrival')} </span>{row.oldestReceivedOn}</td>
        <td><details>
          <summary>{t('{count} receipts', { count: row.receiptCount })}</summary>
          <ul>{row.receipts.map((one) => <li key={one.receiptId}>
            {one.orderNumber} · {one.itemCode} · {one.quantity} {one.unitCode ?? ''} · {one.receivedOn} · {one.supplyAmount == null
              ? t('no price on the order') : won(one.supplyAmount)}{one.returnedOnLine > 0
              ? ` · ${t('{quantity} returned on this line', { quantity: `${one.returnedOnLine} ${one.unitCode ?? ''}`.trim() })}` : ''}
          </li>)}</ul>
          {row.receiptCount > row.receipts.length
            && <p className="inspector-hint ui-flush">{t('and {count} more, newer', { count: row.receiptCount - row.receipts.length })}</p>}
        </details></td>
      </tr>)}</tbody>
    </table>}
  </section>
}
