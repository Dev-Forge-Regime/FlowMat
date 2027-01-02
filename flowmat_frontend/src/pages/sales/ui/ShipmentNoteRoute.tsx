import { Link, useParams } from 'react-router-dom'
import { usePartnerQuery } from '../../../entities/partner/api/usePartners'
import { useBillingProfileQuery } from '../../../entities/billing/api/useBilling'
import { useProjectsQuery } from '../../../entities/project/api/useProjectsQuery'
import { useShipmentQuery } from '../../../entities/sales/api/useSalesShipments'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { customerItemText } from '../../../shared/lib/customerItem'
import './sales.css'

/**
 * A shipment's delivery note, to print or save as PDF from the browser (docs/architecture/adr/ADR-054-sales-shipments.md decision
 * 8): who receives it, what left and at what price. Supply value and tax are on the sales invoice (ADR-056); the sender is the
 * company's business details, or the project's name before they are entered.
 */
export function ShipmentNoteRoute() {
  const { projectId = '', shipmentId = '' } = useParams<{ projectId: string; shipmentId: string }>()
  const query = useShipmentQuery(shipmentId)
  const shipment = query.data
  const customer = usePartnerQuery(shipment?.partnerId ?? null).data
  const project = (useProjectsQuery().data ?? []).find((one) => one.projectId === projectId)
  // The company's own details when they are in (ADR-056 decision 2); the project's name until then.
  const company = useBillingProfileQuery(projectId).data

  if (query.isPending) return <p className="sales-route">{t('Loading the shipment...')}</p>
  if (query.isError || !shipment) return <p role="alert" className="sales-route">{errorMessage(query.error, t('Could not load the shipment.'))}</p>

  // Only when the customer's codes were kept: without them the note is as it always was (ADR-119).
  const coded = shipment.lines.some((line) => line.customerItemCode)

  return <div className="sales-route shipment-note">
    <div className="no-print ui-print-bar">
      <Link to={`/projects/${encodeURIComponent(projectId)}/sales`} className="ui-back-link">{t('Back to sales orders')}</Link>
      <button type="button" onClick={() => window.print()}>{t('Print')}</button>
    </div>
    <h1>{t('Delivery note')}</h1>
    {shipment.status === 'cancelled' && <p role="note"><strong>{t('Cancelled: {reason}', { reason: shipment.cancelReason ?? '' })}</strong></p>}
    <dl aria-label={t('Shipment')} className="note-facts">
      <dt>{t('Number')}</dt><dd>{shipment.shipmentNumber}</dd>
      <dt>{t('Sales order')}</dt><dd>{shipment.orderNumber ?? '—'}</dd>
      <dt>{t('Customer order number')}</dt><dd>{shipment.customerReference ?? '—'}</dd>
      <dt>{t('Shipped on')}</dt><dd>{shipment.shippedOn}</dd>
      <dt>{t('From')}</dt><dd>{company ? `${company.companyName} (${company.businessNumber})` : project?.projectName ?? '—'}</dd>
    </dl>
    <dl aria-label={t('Customer')} className="note-facts">
      <dt>{t('Customer')}</dt><dd>{shipment.partnerName ?? '—'}</dd>
      <dt>{t('Business number')}</dt><dd>{customer?.businessNumber ?? '—'}</dd>
      <dt>{t('Representative')}</dt><dd>{customer?.representative ?? '—'}</dd>
      <dt>{t('Address')}</dt><dd>{customer?.address ?? '—'}</dd>
    </dl>
    <table aria-label={t('Delivery note lines')} data-width="full" data-align="left">
      <thead><tr>
        <th>#</th><th>{t('Item')}</th>{coded && <th>{t('Your item')}</th>}<th>{t('Quantity')}</th><th>{t('Unit')}</th><th>{t('Unit price')}</th><th>{t('Value')}</th><th>LOT</th>
      </tr></thead>
      <tbody>{shipment.lines.map((line) => <tr key={line.lineId}>
        <td>{line.lineNo}</td>
        <td>{line.itemCode} · {line.itemName}</td>
        {coded && <td>{customerItemText(line) ?? '—'}</td>}
        <td>{formatQty(line.quantity)}</td>
        <td>{line.unitCode ?? '—'}</td>
        <td>{formatQty(line.unitPrice)}</td>
        <td>{formatQty(line.lineValue)}</td>
        <td>{line.lotNo ?? '—'}</td>
      </tr>)}</tbody>
      <tfoot><tr><td colSpan={coded ? 6 : 5}>{t('Total')}</td><td>{formatQty(shipment.shipmentValue)}</td><td /></tr></tfoot>
    </table>
    {shipment.note && <p>{t('Note')}: {shipment.note}</p>}
    <p className="inspector-hint no-print">{t('Supply value and tax are shown on sales invoices.')}</p>
  </div>
}
