import { useRef, useState } from 'react'
import type { SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { useOrderReturnsQuery, useReturnMutations } from '../../../entities/sales/api/useSalesReturns'
import { useOrderShipmentsQuery } from '../../../entities/sales/api/useSalesShipments'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { localToday } from '../model/salesOrderModel'
import { returnableLines, returnPayload, type ReturnForm } from '../model/returnModel'
import { StatusMark } from '../../../shared/ui/StatusBadge'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `return-${Date.now()}-${Math.random()}`
}

/**
 * What the customer sent back (docs/architecture/adr/ADR-069-sales-returns.md): part of a shipped line goes back into stock with
 * its LOT; one to be sent again is left to ship once more. One request id is kept until it is answered, so a repeat after a lost
 * answer does not take stock back twice. Below, the order's returns, each with a way to cancel it.
 */
export function ReturnPanel({ projectId, order }: { projectId: string; order: SalesOrderDto }) {
  const shipments = useOrderShipmentsQuery(projectId, order.salesOrderId)
  const returns = useOrderReturnsQuery(projectId, order.salesOrderId)
  const { create, cancel } = useReturnMutations(projectId, order.salesOrderId)
  const [form, setForm] = useState<ReturnForm>(() => ({ shipmentLineId: '', quantity: '', location: '', replace: false,
    returnedOn: localToday(new Date()), reason: '' }))
  const [problem, setProblem] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const requestId = useRef(newRequestId())
  const lines = returnableLines(shipments.data ?? [], returns.data ?? [])
  const list = returns.data ?? []
  const shown = problem ?? (create.isError ? errorMessage(create.error) : null)
  if (lines.length === 0 && list.length === 0) return null

  function submit() {
    const payload = returnPayload(form, lines, requestId.current)
    setProblem(payload.error)
    if (!payload.input) return
    create.mutate(payload.input, { onSuccess: () => {
      requestId.current = newRequestId()
      setForm({ ...form, shipmentLineId: '', quantity: '', reason: '' })
    } })
  }

  return <section aria-label={t('Returns')} className="ui-stack--snug ui-subsection">
    <h3 className="ui-flush">{t('Returns')}</h3>
    {lines.length > 0 && <fieldset aria-label={t('Take back')} className="ui-stack--tight return-form">
      <legend>{t('Take back')}</legend>
      <label>{t('Shipped line')}<select value={form.shipmentLineId} onChange={(event) => setForm({ ...form, shipmentLineId: event.target.value })}>
        <option value="">{t('Choose what came back')}</option>
        {lines.map((line) => <option key={line.shipmentLineId} value={line.shipmentLineId}>{line.label}</option>)}
      </select></label>
      <div className="ui-flex-row ui-wrap-row">
        <label>{t('Quantity')}<input inputMode="decimal" value={form.quantity} data-width="tiny"
          onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></label>
        <label>{t('Returned on')}<input type="date" value={form.returnedOn} onChange={(event) => setForm({ ...form, returnedOn: event.target.value })} /></label>
        <label>{t('Back to location')}<input value={form.location} maxLength={100} placeholder={t('Where it left from')}
          onChange={(event) => setForm({ ...form, location: event.target.value })} /></label>
      </div>
      <label>{t('Reason')}<input value={form.reason} maxLength={500} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></label>
      <label className="ui-choice"><input type="checkbox" checked={form.replace}
        onChange={(event) => setForm({ ...form, replace: event.target.checked })} />{t('Send it again (left to ship once more)')}</label>
      <button type="button" data-align="start" disabled={create.isPending} onClick={submit}>{t('Record return')}</button>
    </fieldset>}
    {shown && <p role="alert">{shown}</p>}
    {list.length > 0 && <div className="ui-scroll-x"><table aria-label={t('Returns of {number}', { number: order.orderNumber })} data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Item')}</th><th className="num">{t('Quantity')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{list.map((one) => <tr key={one.returnId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td>{one.returnNumber} · {one.shipmentNumber}</td>
        <td>{one.itemCode}{one.lotNo ? ` · LOT ${one.lotNo}` : ''}</td>
        <td className="num">{formatQty(one.quantity)}{one.replace ? ` · ${t('to send again')}` : ''}</td>
        <td><StatusMark tone={one.status === 'returned' ? 'good' : 'off'}>{one.status === 'returned' ? t('Returned') : t('Cancelled')}</StatusMark></td>
        <td className="ui-cluster">{one.status === 'returned' && <>
          <input aria-label={t('Reason to cancel {number}', { number: one.returnNumber })} value={reasons[one.returnId] ?? ''}
            maxLength={500} data-width="reason" onChange={(event) => setReasons({ ...reasons, [one.returnId]: event.target.value })} />
          <button type="button" disabled={cancel.isPending || !(reasons[one.returnId] ?? '').trim()}
            onClick={() => cancel.mutate({ returnId: one.returnId, reason: (reasons[one.returnId] ?? '').trim() })}>{t('Cancel return')}</button>
        </>}</td>
      </tr>)}</tbody>
    </table></div>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
  </section>
}
