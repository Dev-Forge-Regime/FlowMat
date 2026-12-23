import type { OpenWorkOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { nameOf, t } from '../../../shared/i18n/t'
import { formatQty } from '../../../shared/lib/formatQty'
import { blockedText } from '../model/openWorkOrders'

/**
 * The open work orders made for an order, to choose which are cancelled when the order is cancelled or closed
 * (docs/architecture/adr/ADR-055-order-to-plan.md decision 6). None is chosen to begin with; one that cannot be chosen says why.
 */
export function OpenWorkOrdersChoice({ workOrders, chosen, disabled, onChange }: { workOrders: OpenWorkOrderDto[]; chosen: string[];
  disabled: boolean; onChange: (chosen: string[]) => void }) {
  return <section aria-label={t('Work orders still open')} className="ui-stack--tight ui-scroll-x">
    <h3 className="ui-flush">{t('Work orders still open')}</h3>
    <p className="inspector-hint ui-flush">
      {t('Tick the ones to cancel together with the order. The rest stay open. If one cannot be cancelled, nothing changes.')}</p>
    <table aria-label={t('Work orders still open')} data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Status')}</th><th>{t('Item')}</th><th className="num">{t('Target')}</th><th className="num">{t('Made')}</th></tr></thead>
      <tbody>{workOrders.map((one) => {
        const number = one.workOrderNumber ?? one.workOrderId
        return <tr key={one.workOrderId}>
          <td><label><input type="checkbox" aria-label={t('Cancel {number} too', { number })} disabled={disabled || one.blockedBy !== null}
            checked={one.blockedBy === null && chosen.includes(one.workOrderId)}
            onChange={(event) => onChange(event.target.checked ? [...chosen, one.workOrderId]
              : chosen.filter((id) => id !== one.workOrderId))} />{number}</label></td>
          <td>{nameOf('workOrderStatus', one.status.replace('_', ' '))}
            {one.blockedBy && <div className="ui-caption">{blockedText(one.blockedBy)}</div>}</td>
          <td>{one.itemCode} · {one.itemName}</td>
          <td className="num">{formatQty(one.targetQuantity)} {one.unitCode ?? ''}</td>
          <td className="num">{formatQty(one.producedQuantity)} {one.unitCode ?? ''}</td>
        </tr>
      })}</tbody>
    </table>
  </section>
}
