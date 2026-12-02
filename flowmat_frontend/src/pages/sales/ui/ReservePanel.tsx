import { useEffect, useRef, useState } from 'react'
import type { SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { useReservationMutations, useReservationOptionsQuery } from '../../../entities/sales/api/useReservations'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { holdLabel, reservationPayload, suggestedHolds } from '../model/reservationModel'
import type { PicksForm } from '../model/shipmentModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `hold-${Date.now()}-${Math.random()}`
}

/**
 * Holds stock for a confirmed order (docs/architecture/adr/ADR-066-sales-order-reservations.md), such as the LOT its work order
 * made, so no other order or work order takes it; a shipment of the line takes it first. The picks start from the server's
 * suggestion; one request id is kept until it is answered, so a repeat after a lost answer does not hold twice. What each line
 * holds is listed with a way to give it back.
 */
export function ReservePanel({ projectId, order }: { projectId: string; order: SalesOrderDto }) {
  const options = useReservationOptionsQuery(order.salesOrderId)
  const { reserve, release } = useReservationMutations(projectId, order.salesOrderId)
  const [picks, setPicks] = useState<PicksForm>({})
  const [formError, setFormError] = useState<string | null>(null)
  const requestId = useRef(newRequestId())
  const lines = (options.data?.lines ?? []).filter((line) => line.leftToReserve > 0 && line.stock.length > 0)
  const held = order.lines.filter((line) => (line.reservations ?? []).length > 0)

  useEffect(() => {
    if (options.data) setPicks(suggestedHolds(options.data))
  }, [options.data])

  function setPick(orderLineId: string, at: number, patch: { inventoryId?: string; quantity?: string }) {
    setPicks({ ...picks, [orderLineId]: (picks[orderLineId] ?? []).map((pick, i) => (i === at ? { ...pick, ...patch } : pick)) })
  }

  function submit() {
    if (!options.data) return
    const payload = reservationPayload({ ...options.data, lines }, picks, requestId.current)
    setFormError(payload.error)
    if (!payload.input) return
    reserve.mutate(payload.input, { onSuccess: () => { requestId.current = newRequestId() } })
  }

  return <section aria-label={t('Held stock')} style={{ display: 'grid', gap: 8, marginTop: 12 }}>
    <h3 style={{ margin: 0 }}>{t('Held stock')}</h3>
    <p className="inspector-hint" style={{ margin: 0 }}>
      {t('Held stock is kept for this order: other orders and work orders cannot take it, and its shipments take it first.')}</p>
    {held.length > 0 && <ul aria-label={t('Stock held for {number}', { number: order.orderNumber })} style={{ margin: 0 }}>
      {held.flatMap((line) => (line.reservations ?? []).map((one) => <li key={one.reservationId}>
        {t('Line {n}', { n: line.lineNo })} · {line.itemCode} · {one.location || t('no location')}{one.lotNo ? ` · LOT ${one.lotNo}` : ''}
        {' · '}{t('{quantity} held', { quantity: formatQty(one.heldQuantity) })}{' '}
        <button type="button" disabled={release.isPending}
          aria-label={t('Release {quantity} of line {n}{lot}', { quantity: formatQty(one.heldQuantity), n: line.lineNo,
            lot: one.lotNo ? ` LOT ${one.lotNo}` : '' })}
          onClick={() => release.mutate({ reservationId: one.reservationId, reason: null })}>{t('Release')}</button>
      </li>))}
    </ul>}
    {options.isError && <p role="alert">{errorMessage(options.error)}</p>}
    {lines.map((line) => <fieldset key={line.orderLineId} aria-label={t('Hold for line {n}', { n: line.lineNo })}
      style={{ display: 'grid', gap: 4 }}>
      <legend>{t('Line {n}: {item} — {left} can still be held', { n: line.lineNo, item: `${line.itemCode} · ${line.itemName}`,
        left: formatQty(line.leftToReserve) })}</legend>
      {(picks[line.orderLineId] ?? []).map((pick, at) => <div key={at} style={{ display: 'flex', gap: 4 }}>
        <select aria-label={t('Line {n} stock to hold {m}', { n: line.lineNo, m: at + 1 })} value={pick.inventoryId} style={{ maxWidth: 300 }}
          onChange={(event) => setPick(line.orderLineId, at, { inventoryId: event.target.value })}>
          <option value="">{t('Choose stock')}</option>
          {line.stock.map((stock) => <option key={stock.inventoryId} value={stock.inventoryId}>{holdLabel(stock)}</option>)}
        </select>
        <input aria-label={t('Line {n} quantity to hold {m}', { n: line.lineNo, m: at + 1 })} inputMode="decimal" value={pick.quantity}
          style={{ width: 70 }} onChange={(event) => setPick(line.orderLineId, at, { quantity: event.target.value })} />
        <button type="button" aria-label={t('Remove stock to hold {m} of line {n}', { n: line.lineNo, m: at + 1 })}
          onClick={() => setPicks({ ...picks, [line.orderLineId]: (picks[line.orderLineId] ?? []).filter((_, i) => i !== at) })}>×</button>
      </div>)}
      <button type="button" style={{ justifySelf: 'start' }}
        onClick={() => setPicks({ ...picks, [line.orderLineId]: [...(picks[line.orderLineId] ?? []), { inventoryId: '', quantity: '' }] })}>
        {t('Add stock')}</button>
    </fieldset>)}
    {lines.length > 0 && <button type="button" style={{ justifySelf: 'start' }} disabled={reserve.isPending} onClick={submit}>
      {t('Hold stock')}</button>}
    {(formError ?? (reserve.isError ? errorMessage(reserve.error) : null)) && <p role="alert">{formError ?? errorMessage(reserve.error)}</p>}
    {release.isError && <p role="alert">{errorMessage(release.error)}</p>}
  </section>
}
