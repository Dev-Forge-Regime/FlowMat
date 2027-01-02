import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchCreditCheck, type CreditCheckDto, type SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { useOrderShipmentsQuery, useShipmentMutations, useShippingOptionsQuery } from '../../../entities/sales/api/useSalesShipments'
import { t } from '../../../shared/i18n/t'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { won } from '../../billing/model/billingModel'
import { formatQty } from '../../../shared/lib/formatQty'
import { localToday } from '../model/salesOrderModel'
import { shipmentPayload, stockLabel, suggestedPicks, type PicksForm } from '../model/shipmentModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `ship-${Date.now()}-${Math.random()}`
}

/**
 * Ships a confirmed order from stock (docs/architecture/adr/ADR-054-sales-shipments.md): the picks start from the server's
 * suggestion, earliest expiry first; one request id is kept until the shipment is answered, so a repeat after a lost answer does
 * not ship twice. Below, the order's shipments, each with its delivery note and a way to cancel it.
 */
export function ShipPanel({ projectId, order }: { projectId: string; order: SalesOrderDto }) {
  const options = useShippingOptionsQuery(order.salesOrderId)
  const shipments = useOrderShipmentsQuery(projectId, order.salesOrderId)
  const { ship, cancel } = useShipmentMutations(projectId, order.salesOrderId)
  const [picks, setPicks] = useState<PicksForm>({})
  // The choices are read again when stock moves or the window comes back: what was typed since stays.
  const [edited, setEdited] = useState(false)
  const [shippedOn, setShippedOn] = useState(() => localToday(new Date()))
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const requestId = useRef(newRequestId())
  // 고객이 여신 한도를 넘겨 출하가 막혔을 때의 금액과 넘기는 이유(ADR-074).
  const [credit, setCredit] = useState<CreditCheckDto | null>(null)
  const [creditReason, setCreditReason] = useState('')
  const lines = options.data?.lines ?? []
  const open = lines.filter((line) => line.remainingQuantity > 0)

  useEffect(() => {
    if (options.data && !edited) setPicks(suggestedPicks(options.data))
  }, [options.data, edited])

  function change(next: PicksForm) {
    setPicks(next)
    setEdited(true)
  }

  function setPick(orderLineId: string, at: number, patch: { inventoryId?: string; quantity?: string }) {
    change({ ...picks, [orderLineId]: (picks[orderLineId] ?? []).map((pick, i) => (i === at ? { ...pick, ...patch } : pick)) })
  }

  function submit(overLimit = false) {
    if (!options.data) return
    const payload = shipmentPayload(options.data, picks, shippedOn, note, requestId.current)
    setFormError(payload.error)
    if (!payload.input) return
    const input = overLimit ? { ...payload.input, overCreditLimit: true, creditReason: creditReason.trim() } : payload.input
    ship.mutate(input, {
      onSuccess: () => {
        requestId.current = newRequestId()
        setEdited(false)
        setNote('')
        setCredit(null)
        setCreditReason('')
      },
      onError: (failure) => {
        if (overLimit || errorStatus(failure) !== 409) return
        fetchCreditCheck(order.salesOrderId).then((check) => setCredit(check.over ? check : null)).catch(() => setCredit(null))
      },
    })
  }

  return <section aria-label={t('Shipping')} className="ui-grid ui-subsection">
    <h3 className="ui-flush">{t('Shipping')}</h3>
    {options.isPending && <p>{t('Loading stock...')}</p>}
    {options.isError && <p role="alert">{errorMessage(options.error)}</p>}
    {options.isSuccess && open.length === 0 && <p className="inspector-hint">{t('Everything on this order has shipped.')}</p>}
    {open.map((line) => <fieldset key={line.orderLineId} aria-label={t('Ship line {n}', { n: line.lineNo })}
      className="ui-field">
      <legend>{t('Line {n}: {item} — {left} of {ordered} left', { n: line.lineNo, item: `${line.itemCode} · ${line.itemName}`,
        left: formatQty(line.remainingQuantity), ordered: formatQty(line.orderedQuantity) })}</legend>
      {line.stock.length === 0 && <p className="inspector-hint">{t('No stock of this item can be shipped now.')}</p>}
      {(picks[line.orderLineId] ?? []).map((pick, at) => <div key={at} className="ui-cluster">
        <select aria-label={t('Line {n} stock {m}', { n: line.lineNo, m: at + 1 })} value={pick.inventoryId} data-width="stock"
          onChange={(event) => setPick(line.orderLineId, at, { inventoryId: event.target.value })}>
          <option value="">{t('Choose stock')}</option>
          {line.stock.map((stock) => <option key={stock.inventoryId} value={stock.inventoryId}>{stockLabel(stock)}</option>)}
        </select>
        <input aria-label={t('Line {n} quantity {m}', { n: line.lineNo, m: at + 1 })} inputMode="decimal" value={pick.quantity}
          data-width="tiny" onChange={(event) => setPick(line.orderLineId, at, { quantity: event.target.value })} />
        <button type="button" aria-label={t('Remove stock {m} of line {n}', { n: line.lineNo, m: at + 1 })}
          onClick={() => change({ ...picks, [line.orderLineId]: (picks[line.orderLineId] ?? []).filter((_, i) => i !== at) })}>×</button>
      </div>)}
      {line.stock.length > 0 && <button type="button" data-align="start"
        onClick={() => change({ ...picks, [line.orderLineId]: [...(picks[line.orderLineId] ?? []), { inventoryId: '', quantity: '' }] })}>
        {t('Add stock')}</button>}
    </fieldset>)}
    {open.length > 0 && <>
      <div className="ui-flex-row">
        <label>{t('Shipped on')}<input type="date" value={shippedOn} onChange={(event) => setShippedOn(event.target.value)} /></label>
        <label className="ui-field--rest">{t('Note')}<input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></label>
      </div>
      <button type="button" disabled={ship.isPending} onClick={() => submit()}>{t('Ship')}</button>
    </>}
    {(formError ?? (ship.isError ? errorMessage(ship.error) : null)) &&
      <p role="alert">{formError ?? errorMessage(ship.error)}</p>}
    {credit && <div role="group" aria-label={t('Credit limit')} className="inspector-hint ui-stack--snug">
      <p className="ui-flush">{t('{customer} owes {total} won with its open orders, over its credit limit of {limit} won.', {
        customer: order.partnerName, total: won(credit.total), limit: won(credit.creditLimit ?? 0) })}</p>
      <div className="ui-reason">
        <label>{t('Reason to ship anyway')}<input value={creditReason} maxLength={500}
          onChange={(event) => setCreditReason(event.target.value)} /></label>
        <button type="button" disabled={ship.isPending || !creditReason.trim()} onClick={() => submit(true)}>
          {t('Ship over the limit')}</button>
      </div>
    </div>}
    {(shipments.data ?? []).length > 0 && <div className="ui-scroll-x"><table aria-label={t('Shipments')} data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Shipped on')}</th><th>{t('Status')}</th><th className="num">{t('Value')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{(shipments.data ?? []).map((one) => <tr key={one.shipmentId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td>{one.shipmentNumber}</td>
        <td>{one.shippedOn}</td>
        <td title={one.creditOverrideReason ?? undefined}>{one.status === 'shipped' ? t('Shipped') : t('Cancelled')}
          {one.creditOverrideReason ? ` · ${t('over the credit limit')}` : ''}</td>
        <td className="num">{formatQty(one.shipmentValue)}</td>
        <td className="ui-cluster">
          <Link to={`/projects/${encodeURIComponent(projectId)}/sales/shipments/${encodeURIComponent(one.shipmentId)}`}>{t('Delivery note')}</Link>
          {one.status === 'shipped' && <>
            <input aria-label={t('Reason to cancel {number}', { number: one.shipmentNumber })} value={reasons[one.shipmentId] ?? ''}
              maxLength={500} data-width="reason" onChange={(event) => setReasons({ ...reasons, [one.shipmentId]: event.target.value })} />
            <button type="button" disabled={cancel.isPending || !(reasons[one.shipmentId] ?? '').trim()}
              onClick={() => cancel.mutate({ shipmentId: one.shipmentId, reason: (reasons[one.shipmentId] ?? '').trim() })}>
              {t('Cancel shipment')}</button>
          </>}
        </td>
      </tr>)}</tbody>
    </table></div>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
  </section>
}
