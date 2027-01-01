import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useBillingProfileQuery } from '../../../entities/billing/api/useBilling'
import { usePartnerQuery } from '../../../entities/partner/api/usePartners'
import { useProjectsQuery } from '../../../entities/project/api/useProjectsQuery'
import { usePurchaseOrderQuery } from '../../../entities/purchasing/api/usePurchaseOrders'
import { useSupplierItemsQuery } from '../../../entities/purchasing/api/useSuppliers'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { won } from '../../billing/model/billingModel'
import type { QuoteTaxType } from '../../sales/model/quoteModel'
import { purchasePrint } from '../model/purchasePrintModel'
import { savedAtText } from '../model/versionHistoryModel'
import { supplierCodesFor } from '../model/supplierModel'
import '../../sales/ui/sales.css'

/**
 * A purchase order to print or save as PDF and hand to the supplier (docs/architecture/adr/ADR-116-purchase-order-print.md): who
 * buys and from whom, where and when it is to arrive, the lines and the amounts in whole won. Notes are the buyer's own, and may
 * name the customer's order, so they are printed only when ticked. Nothing is sent or recorded.
 */
export function PurchaseOrderPrintRoute() {
  const { projectId = '', purchaseOrderId = '' } = useParams<{ projectId: string; purchaseOrderId: string }>()
  const query = usePurchaseOrderQuery(projectId, purchaseOrderId)
  const order = query.data
  const supplier = usePartnerQuery(order?.supplierId ?? null).data
  const usualItems = useSupplierItemsQuery(projectId).data ?? []
  const project = (useProjectsQuery().data ?? []).find((one) => one.projectId === projectId)
  const company = useBillingProfileQuery(projectId).data
  const [taxType, setTaxType] = useState<QuoteTaxType>('taxable')
  const [withNotes, setWithNotes] = useState(false)

  if (query.isPending) return <p className="sales-route">{t('Loading the purchase order...')}</p>
  if (query.isError || !order) return <p role="alert" className="sales-route">{errorMessage(query.error, t('Could not load the purchase order.'))}</p>
  const { lines, coded, dated, amounts, unpriced, noted } = purchasePrint(order, supplierCodesFor(order.supplierName, usualItems), taxType)
  const priced = unpriced < lines.length

  return <div className="sales-route quote-print">
    <div className="no-print quote-print-controls">
      <Link to={`/projects/${encodeURIComponent(projectId)}/inventory?tab=purchasing&order=${encodeURIComponent(purchaseOrderId)}`}
        className="ui-back-link">{t('Back to the purchase order')}</Link>
      <label>{t('Tax')}<select value={taxType} onChange={(event) => setTaxType(event.target.value as QuoteTaxType)}>
        <option value="taxable">{t('Taxable (10%)')}</option>
        <option value="zero_rated">{t('Zero-rated')}</option>
        <option value="exempt">{t('Exempt')}</option>
      </select></label>
      {noted && <label>{t('Print the notes')}<input type="checkbox" checked={withNotes}
        onChange={(event) => setWithNotes(event.target.checked)} /></label>}
      <button type="button" onClick={() => window.print()}>{t('Print')}</button>
    </div>
    {noted && !withNotes && <p className="inspector-hint no-print">
      {t('The notes are left off, as they may name a customer\'s order. Tick the box to print them.')}</p>}
    <h1>{t('Purchase order {orderNumber}', { orderNumber: order.orderNumber })}</h1>
    {order.status === 'draft' && <p role="note"><strong>{t('Draft: this is not an order yet.')}</strong></p>}
    {order.status === 'cancelled' && <p role="note"><strong>{t('Cancelled')}</strong></p>}
    <div className="quote-parties">
      <dl aria-label={t('To')} className="note-facts">
        <dt>{t('To')}</dt><dd>{order.supplierName}</dd>
        <dt>{t('Business number')}</dt><dd>{supplier?.businessNumber ?? '—'}</dd>
        <dt>{t('Contact person')}</dt><dd>{supplier?.contactName ?? '—'}</dd>
        <dt>{t('Address')}</dt><dd>{supplier?.address ?? '—'}</dd>
      </dl>
      <dl aria-label={t('From')} className="note-facts">
        <dt>{t('From')}</dt><dd>{company?.companyName ?? project?.projectName ?? '—'}</dd>
        <dt>{t('Business number')}</dt><dd>{company?.businessNumber ?? '—'}</dd>
        <dt>{t('Representative')}</dt><dd>{company?.representative ?? '—'}</dd>
        <dt>{t('Address')}</dt><dd>{company?.address ?? '—'}</dd>
      </dl>
    </div>
    <dl aria-label={t('Order and delivery')} className="note-facts">
      <dt>{t('Order date')}</dt><dd>{order.orderedAt ? savedAtText(order.orderedAt).slice(0, 10) : '—'}</dd>
      <dt>{t('Delivery by')}</dt><dd>{order.expectedDate ?? '—'}</dd>
      <dt>{t('Deliver to')}</dt><dd>{order.deliverTo ?? '—'}</dd>
    </dl>
    <table aria-label={t('Purchase order lines')} data-width="full" data-align="left">
      <thead><tr><th>#</th><th>{t('Item')}</th>{coded && <th>{t('Their code')}</th>}{dated && <th>{t('Delivery by')}</th>}
        <th>{t('Quantity')}</th><th>{t('Unit')}</th><th>{t('Unit price')}</th><th>{t('Supply')}</th></tr></thead>
      <tbody>{lines.map(({ line, theirCode, expectedDate }) => <tr key={line.lineId}>
        <td>{line.lineNo}</td>
        <td>{[line.itemCode, line.itemName].filter(Boolean).join(' · ')}{withNotes && line.note ? ` (${line.note})` : ''}</td>
        {coded && <td>{theirCode ?? ''}</td>}{dated && <td>{expectedDate ?? '—'}</td>}
        <td>{formatQty(line.quantity)}</td><td>{line.unitCode ?? '—'}</td>
        <td>{line.unitPrice == null ? '—' : formatQty(line.unitPrice)}</td>
        <td>{line.unitPrice == null ? '—' : won(amounts.lines[line.lineId] ?? 0)}</td>
      </tr>)}</tbody>
    </table>
    {priced && <dl aria-label={t('Purchase order amounts')} className="note-facts">
      <dt>{t('Supply')}</dt><dd>{won(amounts.supply)}</dd>
      <dt>{t('Tax')}</dt><dd>{won(amounts.tax)}</dd>
      <dt>{t('Total')}</dt><dd><strong>{won(amounts.total)}</strong></dd>
    </dl>}
    {unpriced > 0 && <p>{unpriced === 1 ? t('1 line without a price') : t('{count} lines without a price', { count: unpriced })}</p>}
    {withNotes && order.note && <p>{t('Note')}: {order.note}</p>}
    {!company && <p className="inspector-hint no-print">{t('Enter the company details under Invoices to show them on the purchase order.')}</p>}
  </div>
}
