import { Link, useParams } from 'react-router-dom'
import { useInvoiceQuery } from '../../../entities/billing/api/useBilling'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { taxTypeText, won } from '../model/billingModel'
import { customerItemText } from '../../../shared/lib/customerItem'
import './billing.css'

/**
 * An invoice to print or save as PDF (docs/architecture/adr/ADR-056-sales-invoices.md): the supplier and the buyer as they were
 * when it was issued, the lines, and the supply amount, tax and total in whole won. The tax invoice itself is issued from the
 * export (decision 9).
 */
export function InvoicePrintRoute() {
  const { projectId = '', invoiceId = '' } = useParams<{ projectId: string; invoiceId: string }>()
  const query = useInvoiceQuery(invoiceId)
  const invoice = query.data
  if (query.isPending) return <p className="billing-route">{t('Loading the invoice...')}</p>
  if (query.isError || !invoice) return <p role="alert" className="billing-route">{errorMessage(query.error, t('Could not load the invoice.'))}</p>
  // Only when the customer's codes were kept: without them the paper is as it always was (ADR-119).
  const coded = invoice.lines.some((line) => line.customerItemCode)
  return <div className="billing-route invoice-print">
    <div className="no-print ui-print-bar">
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing`} className="ui-back-link">{t('Back to invoices')}</Link>
      <button type="button" onClick={() => window.print()}>{t('Print')}</button>
    </div>
    <h1>{t('Invoice')} {invoice.invoiceNumber}</h1>
    {invoice.status === 'cancelled' && <p role="note"><strong>{t('Cancelled: {reason}', { reason: invoice.cancelReason ?? '' })}</strong></p>}
    <div className="ui-cols-2 ui-cols-2--roomy">
      <dl aria-label={t('Seller')} className="note-facts">
        <dt>{t('Seller')}</dt><dd>{invoice.companyName}</dd>
        <dt>{t('Business number')}</dt><dd>{invoice.companyBusinessNumber}</dd>
        <dt>{t('Representative')}</dt><dd>{invoice.companyRepresentative ?? '—'}</dd>
        <dt>{t('Address')}</dt><dd>{invoice.companyAddress ?? '—'}</dd>
      </dl>
      <dl aria-label={t('Buyer')} className="note-facts">
        <dt>{t('Buyer')}</dt><dd>{invoice.partnerName}</dd>
        <dt>{t('Business number')}</dt><dd>{invoice.partnerBusinessNumber ?? '—'}</dd>
        <dt>{t('Representative')}</dt><dd>{invoice.partnerRepresentative ?? '—'}</dd>
        <dt>{t('Address')}</dt><dd>{invoice.partnerAddress ?? '—'}</dd>
      </dl>
    </div>
    <dl aria-label={t('Invoice')} className="note-facts">
      <dt>{t('Issue date')}</dt><dd>{invoice.issueDate}</dd>
      <dt>{t('Payment due')}</dt><dd>{invoice.dueDate}</dd>
      <dt>{t('Tax')}</dt><dd>{taxTypeText(invoice.taxType)}</dd>
    </dl>
    <table aria-label={t('Invoice lines')} data-width="full" data-align="left">
      <thead><tr><th>#</th><th>{t('Shipment')}</th><th>{t('Item')}</th>{coded && <th>{t('Your item')}</th>}<th>{t('Quantity')}</th><th>{t('Unit')}</th><th>{t('Unit price')}</th>
        <th>{t('Supply')}</th></tr></thead>
      <tbody>{invoice.lines.map((line) => <tr key={line.lineId}>
        <td>{line.lineNo}</td><td>{line.shipmentNumber}</td><td>{line.itemCode} · {line.itemName}</td>{coded && <td>{customerItemText(line) ?? '—'}</td>}<td>{formatQty(line.quantity)}</td>
        <td>{line.unitCode ?? '—'}</td><td>{formatQty(line.unitPrice)}</td><td>{won(line.supplyAmount)}</td>
      </tr>)}</tbody>
    </table>
    <dl aria-label={t('Invoice amounts')} className="note-facts">
      <dt>{t('Supply')}</dt><dd>{won(invoice.supplyAmount)}</dd>
      <dt>{t('Tax')}</dt><dd>{won(invoice.taxAmount)}</dd>
      <dt>{t('Total')}</dt><dd><strong>{won(invoice.totalAmount)}</strong></dd>
    </dl>
  </div>
}
