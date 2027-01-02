import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import { useBuyForOrder, useOrderPurchasesQuery, type BoughtDto, type OrderNeedDto } from '../../../entities/sales/api/useOrderPurchases'
import { nameOf, t } from '../../../shared/i18n/t'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { buyPayload, suggestedBuys, type BuyForm, type BuyLineForm } from '../model/orderPurchaseModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `buy-${Date.now()}-${Math.random()}`
}

/**
 * Buying for a sales order (docs/architecture/adr/ADR-115-purchase-from-order.md): what stock and purchases do not cover is
 * drafted to the usual suppliers, and what was bought is followed here. Nothing is ordered from here. Once the order has ended
 * only the purchases are shown, as they stay until someone cancels them.
 */
export function OrderPurchasePanel({ projectId, salesOrderId, suppliers }: {
  projectId: string; salesOrderId: string; suppliers: PartnerDto[]
}) {
  const query = useOrderPurchasesQuery(projectId, salesOrderId)
  const items = query.data?.items ?? []
  const purchases = query.data?.purchases ?? []
  const ended = query.data?.status !== 'confirmed'
  const running = purchases.some((one) => one.status === 'draft' || one.status === 'ordered')
  if (!query.isError && items.length === 0 && purchases.length === 0) return null

  return <section aria-label={t('Buying')} className="ui-grid ui-subsection">
    <h3 className="ui-flush">{t('Buying')}</h3>
    {query.isError && <p role="alert">{errorMessage(query.error, t('Could not read what to buy.'))}</p>}
    {ended && running && <p role="note" className="ui-flush">
      {t('The sales order has ended but its purchases have not. Cancel them under Purchasing if they are not needed.')}</p>}
    {purchases.length > 0 && <Bought projectId={projectId} purchases={purchases} />}
    {/* Started again from the new numbers when they change; what was typed answered the old ones. */}
    {items.length > 0 && query.data && <BuyLines key={JSON.stringify([query.data.bought, items])} projectId={projectId}
      salesOrderId={salesOrderId} bought={query.data.bought} items={items} suppliers={suppliers} onStale={() => void query.refetch()} />}
  </section>
}

function Bought({ projectId, purchases }: { projectId: string; purchases: BoughtDto[] }) {
  return <div className="ui-scroll-x"><table aria-label={t('Bought for this order')} data-width="full" data-align="left">
    <thead><tr><th>{t('Purchase order')}</th><th>{t('Item')}</th><th>{t('Status')}</th><th className="num">{t('Goods received')}</th>
      <th>{t('Expected')}</th></tr></thead>
    <tbody>{purchases.map((one) => <tr key={`${one.purchaseOrderId}-${one.itemId}`} className={one.status === 'cancelled' ? 'is-off' : undefined}>
      <td><Link to={`/projects/${encodeURIComponent(projectId)}/inventory?tab=purchasing&order=${encodeURIComponent(one.purchaseOrderId)}`}>
        {one.orderNumber}</Link> · {one.supplierName}</td>
      <td>{one.itemCode}</td>
      <td>{nameOf('purchaseOrderStatus', one.status)}</td>
      <td className="num">{one.quantity === null ? t('taken off')
        : t('{received} of {quantity}', { received: formatQty(one.receivedQuantity), quantity: formatQty(one.quantity) })}</td>
      <td className="ui-nowrap-text">{one.expectedDate ?? '—'}</td>
    </tr>)}</tbody>
  </table></div>
}

function BuyLines({ projectId, salesOrderId, bought, items, suppliers, onStale }: {
  projectId: string; salesOrderId: string; bought: number; items: OrderNeedDto[]; suppliers: PartnerDto[]; onStale: () => void
}) {
  const buy = useBuyForOrder(projectId, salesOrderId)
  const [form, setForm] = useState<BuyForm>(() => suggestedBuys(items))
  const [formError, setFormError] = useState<string | null>(null)
  const requestId = useRef(newRequestId())

  function change(itemId: string, patch: Partial<BuyLineForm>) {
    setForm({ ...form, [itemId]: { ...form[itemId], ...patch } })
  }

  function submit() {
    const payload = buyPayload(items, form, bought, requestId.current)
    setFormError(payload.error)
    if (payload.input) buy.mutate(payload.input, { onSuccess: () => { requestId.current = newRequestId() } })
  }

  const shownError = formError ?? (buy.isError ? errorMessage(buy.error) : null)
  return <>
    <p className="inspector-hint ui-flush">
      {t('Free stock and purchases already made are taken off. What was bought for this order covers it first. This only writes drafts, one a supplier.')}</p>
    <div className="ui-scroll-x"><table aria-label={t('What to buy')} data-width="full" data-align="left">
      <thead><tr><th>{t('Item')}</th><th className="num">{t('Needed')}</th><th className="num">{t('From stock')}</th>
        <th className="num">{t('From purchases')}</th><th>{t('Buy')}</th><th>{t('Supplier')}</th></tr></thead>
      <tbody>{items.map((item) => {
        const typed = form[item.itemId]
        return <tr key={item.itemId}>
          <td><label className="ui-cluster"><input type="checkbox" aria-label={t('Buy {item}', { item: item.itemCode })} checked={typed.chosen}
            onChange={(event) => change(item.itemId, { chosen: event.target.checked })} />{item.itemCode}</label></td>
          <td className="num">{formatQty(item.need)} {item.unitCode}</td>
          <td className="num">{formatQty(item.fromStock)}</td>
          <td className="num">{formatQty(item.fromPurchases)}
            {item.fromPurchases > 0 && item.undatedPurchases > 0 && <div className="inspector-hint">
              {t('{quantity} on order is late or has no date', { quantity: formatQty(item.undatedPurchases) })}</div>}</td>
          <td><input aria-label={t('Quantity of {item} to buy', { item: item.itemCode })} inputMode="decimal" data-width="tiny" value={typed.quantity}
            onChange={(event) => change(item.itemId, { quantity: event.target.value, chosen: true })} /></td>
          <td><select aria-label={t('Supplier of {item}', { item: item.itemCode })} value={typed.supplierId}
            onChange={(event) => change(item.itemId, { supplierId: event.target.value })}>
            <option value="">{t('Choose a supplier')}</option>
            {item.supplierId && !suppliers.some((one) => one.partnerId === item.supplierId) &&
              <option value={item.supplierId}>{item.supplierName}</option>}
            {suppliers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
          </select></td>
        </tr>
      })}</tbody>
    </table></div>
    {suppliers.length === 0 && <p className="inspector-hint ui-flush">{t('No partner is a supplier yet. Make one a supplier under Partners first.')}</p>}
    <button type="button" data-align="start" disabled={buy.isPending} onClick={submit}>{t('Draft purchase orders')}</button>
    {shownError && <p role="alert">{shownError}</p>}
    {buy.isError && errorStatus(buy.error) === 409 && <button type="button" data-align="start" onClick={onStale}>{t('Read it again')}</button>}
  </>
}
