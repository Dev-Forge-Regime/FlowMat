import { Link, useParams } from 'react-router-dom'
import { useInvoiceQuery } from '../../../entities/billing/api/useBilling'
import { useCreditNotesQuery } from '../../../entities/billing/api/useCreditNotes'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { taxTypeText, won } from '../model/billingModel'
import './billing.css'

/**
 * A credit note to print or save as PDF (ADR-070, ADR-094): the invoice it amends, the reason, both parties as the invoice recorded
 * them when it was issued, the lines, and the supply amount, tax and total taken off. A cancelled one says so.
 */
export function CreditNotePrintRoute() {
  const { projectId = '', invoiceId = '', creditNoteId = '' } = useParams<{ projectId: string; invoiceId: string; creditNoteId: string }>()
  const invoiceQuery = useInvoiceQuery(invoiceId)
  const notesQuery = useCreditNotesQuery(projectId, invoiceId)
  const invoice = invoiceQuery.data
  const note = notesQuery.data?.find((one) => one.creditNoteId === creditNoteId)
  if (invoiceQuery.isPending || notesQuery.isPending) return <p className="billing-route">{t('Loading the credit note...')}</p>
  if (!invoice || !note) {
    return <p role="alert" className="billing-route">
      {errorMessage(invoiceQuery.error ?? notesQuery.error, t('Could not load the credit note.'))}</p>
  }
  const reduction = note.kind === 'allowance'
  return <div className="billing-route invoice-print">
    <div className="no-print ui-print-bar">
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing`} className="ui-back-link">{t('Back to invoices')}</Link>
      <button type="button" onClick={() => window.print()}>{t('Print')}</button>
    </div>
    <h1>{t('Credit note {number}', { number: note.creditNumber })}</h1>
    {note.status === 'cancelled' && <p role="note" className="print-cancelled"><strong>{t('Cancelled: {reason}', { reason: note.cancelReason ?? '' })}</strong></p>}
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
    <dl aria-label={t('Credit note {number}', { number: note.creditNumber })} className="note-facts">
      <dt>{t('Original invoice')}</dt><dd>{invoice.invoiceNumber} · {invoice.issueDate}</dd>
      <dt>{t('Issue date')}</dt><dd>{note.issueDate}</dd>
      <dt>{t('Tax')}</dt><dd>{taxTypeText(invoice.taxType)}</dd>
      <dt>{t('Reason')}</dt><dd>{note.reason}</dd>
    </dl>
    <table aria-label={t('Credit note lines')} data-width="full" data-align="left">
      <thead><tr><th>#</th>{!reduction && <th>{t('Return')}</th>}<th>{t('Item')}</th>
        {!reduction && <><th>{t('Quantity')}</th><th>{t('Unit')}</th><th>{t('Unit price')}</th></>}<th>{t('Supply taken off')}</th></tr></thead>
      <tbody>{note.lines.map((line) => <tr key={line.lineId}>
        <td>{line.lineNo}</td>{!reduction && <td>{line.returnNumber}</td>}<td>{line.itemCode} · {line.itemName}</td>
        {!reduction && <><td>{formatQty(line.quantity ?? 0)}</td><td>{line.unitCode ?? '—'}</td><td>{formatQty(line.unitPrice ?? 0)}</td></>}
        <td>{won(line.supplyAmount)}</td>
      </tr>)}</tbody>
    </table>
    <dl aria-label={t('Credit amounts')} className="note-facts">
      <dt>{t('Supply taken off')}</dt><dd>{won(note.supplyAmount)}</dd>
      <dt>{t('Tax taken off')}</dt><dd>{won(note.taxAmount)}</dd>
      <dt>{t('Total taken off')}</dt><dd><strong>{won(note.totalAmount)}</strong></dd>
    </dl>
  </div>
}
