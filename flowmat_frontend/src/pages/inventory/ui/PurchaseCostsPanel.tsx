import { useRef, useState, type FormEvent } from 'react'
import { usePurchaseCostMutations, usePurchaseCostsQuery, type PurchaseCostDto, type PurchaseCostKind } from '../../../entities/purchasing/api/usePurchaseCosts'
import type { PurchaseOrderDto } from '../../../entities/purchasing/api/usePurchaseOrders'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { localToday } from '../../../shared/lib/localDate'
import { COST_KINDS, costPayload, emptyCostForm, type PurchaseCostForm } from '../model/purchaseCostModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `cost-${Date.now()}-${Math.random()}`
}

function kindText(kind: PurchaseCostKind): string {
  switch (kind) {
    case 'freight': return t('Freight')
    case 'duty': return t('Duty')
    case 'customs': return t('Customs fee')
    case 'insurance': return t('Insurance')
    default: return t('Other cost')
  }
}

/**
 * Freight, duty and other costs of what an order brought (docs/architecture/adr/ADR-117-purchase-extra-costs.md): split over its
 * receipts and added to the profit of the sales orders that ship those LOTs. Stock value and what is owed do not change.
 */
export function PurchaseCostsPanel({ projectId, order }: { projectId: string; order: PurchaseOrderDto }) {
  const query = usePurchaseCostsQuery(projectId, order.purchaseOrderId)
  const { record, cancel } = usePurchaseCostMutations(projectId)
  const [form, setForm] = useState<PurchaseCostForm | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const requestId = useRef(newRequestId())
  const costs = query.data ?? []

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    const payload = costPayload(projectId, form, requestId.current)
    setFormError(payload.error)
    if (payload.input) record.mutate(payload.input, { onSuccess: () => { requestId.current = newRequestId(); setForm(null) } })
  }

  const shownError = formError ?? (record.isError ? errorMessage(record.error) : null)
  return <section aria-label={t('Extra costs')} className="ui-stack--snug">
    <strong>{t('Extra costs')}</strong>
    {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load the extra costs.'))}</p>}
    {costs.length > 0 && <ul aria-label={t('Extra costs of {number}', { number: order.orderNumber })} className="ui-list">
      {costs.map((cost) => <CostRow key={cost.costId} cost={cost} busy={cancel.isPending}
        onCancel={(reason) => cancel.mutate({ costId: cost.costId, reason })} />)}
    </ul>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
    {!form && <button type="button" data-align="start" onClick={() => {
      record.reset()
      setFormError(null)
      setForm(emptyCostForm(localToday(new Date()), order.receipts.map((one) => one.receiptId)))
    }}>{t('Add an extra cost')}</button>}
    {form && <form aria-label={t('New extra cost')} onSubmit={submit} className="ui-stack--snug">
      <p className="inspector-hint ui-flush">
        {t('It is added to the profit of the sales orders that ship these LOTs; stock value does not change. Leave it out if the item\'s unit cost already includes it.')}</p>
      <div className="ui-wrap-row">
        <label>{t('Kind')}<select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as PurchaseCostKind })}>
          {COST_KINDS.map((one) => <option key={one} value={one}>{kindText(one)}</option>)}
        </select></label>
        <label>{t('Charged by')}<input value={form.vendorName} maxLength={100} onChange={(event) => setForm({ ...form, vendorName: event.target.value })} /></label>
        <label>{t('Date')}<input type="date" value={form.incurredOn} onChange={(event) => setForm({ ...form, incurredOn: event.target.value })} /></label>
        <label>{t('Amount before tax')}<input inputMode="numeric" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
        <label>{t('Split by')}<select value={form.basis} onChange={(event) => setForm({ ...form, basis: event.target.value as PurchaseCostForm['basis'] })}>
          <option value="value">{t('value received')}</option>
          <option value="quantity">{t('quantity received')}</option>
        </select></label>
        <label>{t('Note')}<input value={form.note} maxLength={500} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
      </div>
      <fieldset className="ui-stack--tight"><legend>{t('Receipts that bear it')}</legend>
        {order.receipts.map((one) => <label key={one.receiptId} className="ui-cluster"><input type="checkbox"
          checked={form.receiptIds.includes(one.receiptId)} onChange={(event) => setForm({ ...form, receiptIds: event.target.checked
            ? [...form.receiptIds, one.receiptId] : form.receiptIds.filter((id) => id !== one.receiptId) })} />
          {`${one.itemCode} ${formatQty(one.quantity)}${one.lotNo ? ` · LOT ${one.lotNo}` : ` · ${t('no LOT')}`}`}</label>)}
      </fieldset>
      {order.receipts.some((one) => !one.lotNo && form.receiptIds.includes(one.receiptId)) && <p className="ui-warning ui-flush">
        {t('What a receipt without a LOT bears cannot be followed to an order, so it is in no order\'s profit.')}</p>}
      {shownError && <p role="alert">{shownError}</p>}
      <div className="ui-wrap-row">
        <button type="submit" disabled={record.isPending}>{t('Record the cost')}</button>
        <button type="button" onClick={() => setForm(null)}>{t('Cancel')}</button>
      </div>
    </form>}
  </section>
}

function CostRow({ cost, busy, onCancel }: { cost: PurchaseCostDto; busy: boolean; onCancel: (reason: string) => void }) {
  const [reason, setReason] = useState<string | null>(null)
  const off = cost.status === 'cancelled'
  return <li className={off ? 'is-off' : undefined}>
    {`${cost.costNumber} · ${kindText(cost.kind)} · ${cost.vendorName} · ${cost.incurredOn} · `}{t('{amount} won', { amount: formatQty(cost.amount) })}
    {off && ` · ${t('Cancelled: {reason}', { reason: cost.cancelReason ?? '' })}`}
    <div className="inspector-hint">{cost.shares.map((one) =>
      `${one.orderNumber} ${one.itemCode ?? ''}${one.lotNo ? ` LOT ${one.lotNo}` : ''}: ${formatQty(one.amount)}`).join(' · ')}</div>
    {!off && reason === null && <button type="button" aria-label={t('Cancel {number}', { number: cost.costNumber })}
      onClick={() => setReason('')}>{t('Cancel')}</button>}
    {!off && reason !== null && <div className="ui-wrap-row">
      <label>{t('Reason to cancel')}<input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
      <button type="button" disabled={busy || !reason.trim()} onClick={() => onCancel(reason.trim())}>{t('Cancel the cost')}</button>
      <button type="button" onClick={() => setReason(null)}>{t('Keep it')}</button>
    </div>}
  </li>
}
