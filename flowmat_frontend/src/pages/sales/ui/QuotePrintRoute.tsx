import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useBillingProfileQuery } from '../../../entities/billing/api/useBilling'
import { usePartnerQuery } from '../../../entities/partner/api/usePartners'
import { useProjectsQuery } from '../../../entities/project/api/useProjectsQuery'
import { useSalesOrderQuery } from '../../../entities/sales/api/useSalesOrders'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { won } from '../../billing/model/billingModel'
import { quoteAmounts, validUntil, type QuoteTaxType } from '../model/quoteModel'
import { lineDue } from '../model/dueDateModel'
import { customerItemText } from '../../../shared/lib/customerItem'
import './sales.css'

const VALID_DAYS = [7, 15, 30, 60, 90]

/**
 * A quote to print or save as PDF and send to the customer (docs/architecture/adr/ADR-064-quote-print.md): who quotes and to
 * whom, the lines, and the supply amount, tax and total in whole won worked out as the invoice will. How long it is good for and
 * the tax are chosen for the print and not stored.
 */
export function QuotePrintRoute() {
  const { projectId = '', salesOrderId = '' } = useParams<{ projectId: string; salesOrderId: string }>()
  const query = useSalesOrderQuery(salesOrderId)
  const order = query.data
  const customer = usePartnerQuery(order?.partnerId ?? null).data
  const project = (useProjectsQuery().data ?? []).find((one) => one.projectId === projectId)
  const company = useBillingProfileQuery(projectId).data
  const [days, setDays] = useState(30)
  const [taxType, setTaxType] = useState<QuoteTaxType>('taxable')

  if (query.isPending) return <p className="sales-route">{t('Loading the quote...')}</p>
  if (query.isError || !order) return <p role="alert" className="sales-route">{errorMessage(query.error, t('Could not load the quote.'))}</p>
  // Only when the customer's codes were kept: without them the paper is as it always was (ADR-119).
  const coded = order.lines.some((line) => line.customerItemCode)
  // Only when a line is due on a day of its own (ADR-120).
  const dated = order.lines.some((line) => line.dueDate)
  const amounts = quoteAmounts(order, taxType)
  // A closed order was confirmed first (ADR-067): it prints as an order confirmation, not as a quote.
  const confirmed = order.status === 'confirmed' || order.status === 'closed'

  return <div className="sales-route quote-print">
    <div className="no-print quote-print-controls">
      <Link to={`/projects/${encodeURIComponent(projectId)}/sales`} className="ui-back-link">{t('Back to sales orders')}</Link>
      {!confirmed && <label>{t('Good for')}<select value={days} onChange={(event) => setDays(Number(event.target.value))}>
        {VALID_DAYS.map((one) => <option key={one} value={one}>{t('{days} days', { days: one })}</option>)}
      </select></label>}
      <label>{t('Tax')}<select value={taxType} onChange={(event) => setTaxType(event.target.value as QuoteTaxType)}>
        <option value="taxable">{t('Taxable (10%)')}</option>
        <option value="zero_rated">{t('Zero-rated')}</option>
        <option value="exempt">{t('Exempt')}</option>
      </select></label>
      <button type="button" onClick={() => window.print()}>{t('Print')}</button>
    </div>
    <h1>{confirmed ? t('Order confirmation') : t('Quotation')} {order.orderNumber}</h1>
    {order.status === 'cancelled' && <p role="note"><strong>{t('Cancelled: {reason}', { reason: order.cancelReason ?? '' })}</strong></p>}
    <div className="quote-parties">
      <dl aria-label={t('From')} className="note-facts">
        <dt>{t('From')}</dt><dd>{company?.companyName ?? project?.projectName ?? '—'}</dd>
        <dt>{t('Business number')}</dt><dd>{company?.businessNumber ?? '—'}</dd>
        <dt>{t('Representative')}</dt><dd>{company?.representative ?? '—'}</dd>
        <dt>{t('Address')}</dt><dd>{company?.address ?? '—'}</dd>
      </dl>
      <dl aria-label={t('To')} className="note-facts">
        <dt>{t('To')}</dt><dd>{order.partnerName}</dd>
        <dt>{t('Business number')}</dt><dd>{customer?.businessNumber ?? '—'}</dd>
        <dt>{t('Contact person')}</dt><dd>{customer?.contactName ?? '—'}</dd>
        <dt>{t('Customer order number')}</dt><dd>{order.customerReference ?? '—'}</dd>
      </dl>
    </div>
    <dl aria-label={t('Quote')} className="note-facts">
      <dt>{t('Date')}</dt><dd>{order.orderDate}</dd>
      {!confirmed && <><dt>{t('Good until')}</dt><dd>{validUntil(order.orderDate, days)}</dd></>}
      <dt>{t('Delivery by')}</dt><dd>{order.dueDate ?? '—'}</dd>
    </dl>
    <table aria-label={t('Quote lines')} data-width="full" data-align="left">
      <thead><tr><th>#</th><th>{t('Item')}</th>{coded && <th>{t('Your item')}</th>}{dated && <th>{t('Delivery by')}</th>}<th>{t('Quantity')}</th><th>{t('Unit')}</th><th>{t('Unit price')}</th><th>{t('Supply')}</th></tr></thead>
      <tbody>{order.lines.map((line) => <tr key={line.lineId}>
        <td>{line.lineNo}</td><td>{line.itemCode} · {line.itemName}{line.note ? ` (${line.note})` : ''}</td>{coded && <td>{customerItemText(line) ?? '—'}</td>}{dated && <td className="ui-nowrap-text">{lineDue(order, line) ?? '—'}</td>}<td>{formatQty(line.quantity)}</td>
        <td>{line.unitCode ?? '—'}</td><td>{formatQty(line.unitPrice)}</td><td>{won(amounts.lines[line.lineId] ?? 0)}</td>
      </tr>)}</tbody>
    </table>
    <dl aria-label={t('Quote amounts')} className="note-facts">
      <dt>{t('Supply')}</dt><dd>{won(amounts.supply)}</dd>
      <dt>{t('Tax')}</dt><dd>{won(amounts.tax)}</dd>
      <dt>{t('Total')}</dt><dd><strong>{won(amounts.total)}</strong></dd>
    </dl>
    {order.note && <p>{t('Note')}: {order.note}</p>}
    {!company && <p className="inspector-hint no-print">{t('Enter the company details under Invoices to show them on the quote.')}</p>}
  </div>
}
