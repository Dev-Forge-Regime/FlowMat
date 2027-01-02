import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SalesOrderDto, SalesOrderLineDto } from '../../../entities/sales/api/useSalesOrders'
import { useOrderLinePlan, usePlanSuggestionsQuery, usePlanTargetsQuery, type PlanSuggestionDto } from '../../../entities/sales/api/useOrderPlan'
import type { PlanPreview } from '../../../entities/production/api/usePlanPreview'
import { nameOf, t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { endsLate, leftToMake } from '../model/salesOrderModel'
import { lineDue } from '../model/dueDateModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `plan-${Date.now()}-${Math.random()}`
}

/**
 * Production for a confirmed order (docs/architecture/adr/ADR-055-order-to-plan.md): each line shows the work orders made for it
 * and plans more from a published flow that brings its item; the confirmed plan's draft work order names the line. The suggestion
 * (ADR-065) says how much is still to plan once its work orders and the free stock are counted, and starts the plan at it.
 */
export function OrderPlanPanel({ projectId, order }: { projectId: string; order: SalesOrderDto }) {
  const suggestions = usePlanSuggestionsQuery(projectId, order.salesOrderId)
  const byLine = new Map((suggestions.data ?? []).map((one) => [one.lineId, one]))
  return <section aria-label={t('Production')} className="ui-grid ui-subsection">
    <h3 className="ui-flush">{t('Production')}</h3>
    {order.lines.map((line) => <LinePlan key={line.lineId} projectId={projectId} order={order} line={line}
      suggestion={suggestions.isSuccess ? byLine.get(line.lineId) ?? null : undefined} />)}
  </section>
}

/** `suggestion`: undefined while it loads, null when the line has nothing left to ship. */
function LinePlan({ projectId, order, line, suggestion }: { projectId: string; order: SalesOrderDto; line: SalesOrderLineDto;
  suggestion: PlanSuggestionDto | null | undefined }) {
  const [open, setOpen] = useState(false)
  const toMake = leftToMake(line)
  const made = line.workOrders ?? []
  const initial = suggestion && suggestion.toPlan > 0 ? suggestion.toPlan : toMake || line.quantity
  return <div role="group" aria-label={t('Production for line {n}', { n: line.lineNo })} className="ui-stack--tight">
    <p className="ui-flush">{t('Line {n}: {item} — {left} left to make', { n: line.lineNo, item: `${line.itemCode} · ${line.itemName}`,
      left: formatQty(toMake) })}</p>
    {suggestion && <p role="note" aria-label={t('Suggestion for line {n}', { n: line.lineNo })} className="ui-flush">
      {suggestion.toPlan > 0
        ? t('Plan {plan} more: {coming} coming from work orders, {stock} from free stock.', { plan: formatQty(suggestion.toPlan),
          coming: formatQty(suggestion.openWorkOrderQuantity), stock: formatQty(suggestion.fromStock) })
        : t('Covered: {coming} coming from work orders, {stock} from free stock.', {
          coming: formatQty(suggestion.openWorkOrderQuantity), stock: formatQty(suggestion.fromStock) })}
      {(suggestion.reservedQuantity ?? 0) > 0 && ` ${t('{quantity} is held for it.', { quantity: formatQty(suggestion.reservedQuantity) })}`}
    </p>}
    {made.length > 0 && <ul aria-label={t('Work orders for line {n}', { n: line.lineNo })} className="ui-flush">
      {made.map((one) => <li key={one.workOrderId}>{one.workOrderNumber ?? one.workOrderId} · {nameOf('workOrderStatus', one.status.replace('_', ' '))} ·{' '}
        {formatQty(one.targetQuantity)}</li>)}
    </ul>}
    {!open && <button type="button" data-align="start" onClick={() => setOpen(true)}>{t('Plan production')}</button>}
    {open && <PlanForm projectId={projectId} order={order} line={line} initial={initial} onDone={() => setOpen(false)} />}
  </div>
}

function PlanForm({ projectId, order, line, initial, onDone }: { projectId: string; order: SalesOrderDto; line: SalesOrderLineDto;
  initial: number; onDone: () => void }) {
  const targets = usePlanTargetsQuery(projectId, line.itemId)
  const { preview, confirm } = useOrderLinePlan(projectId)
  const [targetId, setTargetId] = useState('')
  const [quantity, setQuantity] = useState(String(initial))
  const [supplier, setSupplier] = useState('')
  const [plan, setPlan] = useState<PlanPreview | null>(null)
  const requestId = useRef(newRequestId())
  const options = targets.data ?? []
  const target = options.find((one) => one.processIoId === targetId) ?? options[0]
  const shortages = (plan?.requirements ?? []).filter((row) => row.itemId && (row.shortage ?? 0) > 0)
  const amount = Number(quantity)
  const valid = Boolean(target) && quantity.trim() !== '' && amount > 0

  function look() {
    if (!target || !valid) return
    setPlan(null)
    preview.mutate({ workflowId: target.workflowId, target: { processIoId: target.processIoId, quantity: amount } }, { onSuccess: setPlan })
  }

  function go() {
    if (!target || !plan) return
    confirm.mutate({ workflowId: target.workflowId, target: { processIoId: target.processIoId, quantity: amount }, basis: plan.basis,
      requestId: requestId.current, supplierName: supplier.trim() || null, demand: { type: 'sales_order_line', id: line.lineId } },
    { onSuccess: () => { requestId.current = newRequestId(); onDone() } })
  }

  if (targets.isPending) return <p>{t('Looking for flows that make this item...')}</p>
  if (options.length === 0) {
    return <p className="inspector-hint">{t('No published flow makes this item. Draw one with it at an output port and publish it.')}{' '}
      <Link to="/">{t('Back to home')}</Link></p>
  }
  return <div className="ui-stack--tight">
    <label>{t('Flow and output')}<select value={target?.processIoId ?? ''} onChange={(event) => { setTargetId(event.target.value); setPlan(null) }}>
      {options.map((one) => <option key={one.processIoId} value={one.processIoId}>
        {t('{workflowId} · {processId} · {processIoId} (rev {revisionNo})', { workflowId: one.workflowName ?? one.workflowId, processId: one.processName ?? one.processId, processIoId: one.portName ?? one.processIoId, revisionNo: one.revisionNo })}
      </option>)}
    </select></label>
    <label>{t('Quantity to make')}<input inputMode="decimal" value={quantity} data-width="short"
      onChange={(event) => { setQuantity(event.target.value); setPlan(null) }} /></label>
    <button type="button" disabled={!valid || preview.isPending} onClick={look}>{t('Preview plan')}</button>
    {plan && <div role="status" aria-label={t('Plan for line {n}', { n: line.lineNo })} className="ui-stack--close">
      <span>{plan.feasible ? t('The flow can make it.') : t('The flow cannot make it as planned.')}</span>
      {plan.finishAt && <span>{t('Ends {at}', { at: plan.finishAt.slice(0, 16).replace('T', ' ') })}</span>}
      {endsLate(plan.finishAt, lineDue(order, line)) && <strong>{t('Ends after the due date {date}.', { date: lineDue(order, line) ?? '' })}</strong>}
      {plan.limits.filter((limit) => limit.kind !== 'equipment-time').map((limit) => <span key={`${limit.kind}-${limit.at}`}>{translateServerMessage(limit.message)}</span>)}
      {shortages.length > 0 && <>
        <span>{t('Short: {items}', { items: shortages.map((row) => `${row.itemName ?? row.itemId} ${formatQty(row.shortage)} ${row.unit ?? ''}`.trim()).join(', ') })}</span>
        <label>{t('Supplier for the shortages')}<input value={supplier} maxLength={100} onChange={(event) => setSupplier(event.target.value)} /></label>
      </>}
      <button type="button" disabled={!plan.feasible || confirm.isPending || (shortages.length > 0 && !supplier.trim())} onClick={go}>
        {t('Confirm plan')}</button>
    </div>}
    {(preview.isError || confirm.isError) && <p role="alert">{errorMessage(preview.error ?? confirm.error)}</p>}
    <button type="button" data-align="start" onClick={onDone}>{t('Close')}</button>
  </div>
}
