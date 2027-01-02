import { useEffect, useRef, useState, type FormEvent } from 'react'
import { showDetail, showForm, showRow } from '../../../shared/ui/stackedForm'
import { Link, useSearchParams } from 'react-router-dom'
import {
  useOrderSupplierNamesQuery,
  usePurchaseOrderMutations,
  usePurchaseOrderPagesQuery,
  usePurchaseOrderQuery,
  type PurchaseOrderDto,
  type PurchaseOrderStatus,
  type PurchaseReturnDto,
} from '../../../entities/purchasing/api/usePurchaseOrders'
import { useSuppliersQuery } from '../../../entities/purchasing/api/useSuppliers'
import { useUpdateItemMutation } from '../../../entities/catalog/api/useUpdateItemMutation'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useStockOfItems } from '../../../entities/inventory/api/useInventoriesQuery'
import { useIsProjectOwner } from '../../../entities/project/api/useIsProjectOwner'
import { useProjectTimeZone } from '../../../entities/project/api/useProjectTimeZone'
import { useInspectionStandardsQuery } from '../../../entities/quality/api/useInspectionStandards'
import { useNonconformitiesQuery, useNonconformityQuery } from '../../../entities/quality/api/useNonconformities'
import { receiptChecklist } from '../../../entities/quality/model/standardModel'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { localToday } from '../../../shared/lib/localDate'
import { newRequestId } from '../../../shared/lib/requestId'
import type { ItemDto } from '../../../shared/types/api'
import { projectToday } from '../model/equipmentScheduleModel'
import { isActiveItem, pickableItems } from '../model/itemStatusModel'
import {
  EMPTY_LINE,
  EMPTY_ORDER_FORM,
  MOST_LINES,
  PURCHASE_STATUSES,
  approvalNote,
  approvalState,
  approvedText,
  canApprove,
  costSuggestion,
  creditChangeText,
  creditForm,
  creditPayload,
  creditText,
  dateChangeText,
  datesForm,
  datesPayload,
  isLate,
  linePriceText,
  lineText,
  ncrChoiceText,
  orderActions,
  orderCreditText,
  orderForm,
  orderPayload,
  orderValueText,
  owedQuantity,
  receiptLot,
  receiptText,
  receiveForm,
  receivePayload,
  returnChoices,
  returnForm,
  returnPayload,
  returnText,
  stockChoiceText,
  withPasted,
  withdrawPayload,
  type CreditForm,
  type DatesForm,
  type OrderForm,
  type OrderLineForm,
  type ReceiveLineForm,
  type ReturnForm,
} from '../model/purchaseOrderModel'
import { findSupplier, leadTimeDate, leadTimeText, supplierChoices, supplierProblem } from '../model/supplierModel'
import { PurchaseCostsPanel } from './PurchaseCostsPanel'
import { LOCATION_OPTIONS_ID, LocationOptions } from './LocationOptions'
import { PurchaseApprovalLimit } from './PurchaseApprovalLimit'
import { ReceivedLotChecks } from './ReceivedLotChecks'
import { nameOf, t } from '../../../shared/i18n/t'
import { PasteLines } from '../../../shared/ui/PasteLines'
import { LINE_KEYS, useLineKeys } from '../../../shared/ui/lineKeys'
import { StatusBadge } from '../../../shared/ui/StatusBadge'
import { askConfirm, askText } from '../../../shared/ui/ask'
import { LoadingState, EmptyState } from '../../../shared/ui/States'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'

/**
 * Purchase orders (docs/architecture/adr/ADR-027-purchasing.md, docs/domain/purchasing.md): a draft lists what to buy from a
 * supplier, ordering fixes it, and what arrives is received into stock line by line. The rest of a partly received order can
 * be closed; one with nothing received is cancelled. An order past its expected date is marked late, a LOT received on it
 * opens its receipt checks, and suppliers already used are suggested (PO10-PO11). Once the project lists suppliers, the listed
 * active ones are offered and a supplier's lead time suggests the expected date (PO20-PO21).
 */
export function PurchaseOrdersPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const [status, setStatus] = useState<'' | PurchaseOrderStatus>('')
  const search = useSearchText()
  // Filtered and paged on the server: an order not on a loaded page is still found (docs/architecture/adr/ADR-103-list-paging.md).
  const query = usePurchaseOrderPagesQuery(projectId, { ...(status ? { status } : {}), ...(search.text ? { q: search.text } : {}) })
  const { create, update, order, cancel, close, receive, changeDates, giveBack, approve, credit, changeCredit } = usePurchaseOrderMutations(projectId)
  const owner = useIsProjectOwner(projectId)
  const me = useCurrentUserQuery().data?.userId
  const [searchParams] = useSearchParams()
  // Opened from elsewhere, such as a nonconformity to send back (PO37), with that order chosen.
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('order'))
  // A return can name the NCR that decided it; the NCR's link names it in the address (PO42).
  const ncrParam = searchParams.get('ncr')
  // Only the ones a return can name are read: open, with Return to supplier saved.
  const ncrChoices = useNonconformitiesQuery(projectId, { status: 'open', disposition: 'return_to_supplier' }).data
  const linkedNcr = useNonconformityQuery(projectId, ncrParam).data
  const linkedNcrId = ncrChoices?.some((one) => one.nonconformityId === ncrParam) ? ncrParam ?? '' : ''
  const [editing, setEditing] = useState<PurchaseOrderDto | null>(null)
  const [form, setForm] = useState<OrderForm>(EMPTY_ORDER_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [receiving, setReceiving] = useState<ReceiveLineForm[] | null>(null)
  const [receiveError, setReceiveError] = useState<string | null>(null)
  const [requestId, setRequestId] = useState(newRequestId)
  const [checking, setChecking] = useState<{ lotId: string; lotNo: string; itemId: string } | null>(null)
  const standards = useInspectionStandardsQuery(projectId).data ?? []
  const today = projectToday(useProjectTimeZone(projectId).query.data?.timeZone, new Date())
  const shown = query.data?.pages.flatMap((page) => page.items) ?? []
  // Read by itself, so that it stays open whatever the filter and the pages loaded.
  const selectedQuery = usePurchaseOrderQuery(projectId, selectedId, shown.find((one) => one.purchaseOrderId === selectedId))
  const selected = selectedQuery.data?.projectId === projectId ? selectedQuery.data : null
  // What arrived on it is looked up in the stock of its items: what can go back, and the LOTs to check.
  const stock = useStockOfItems(projectId, selected?.receipts.length ? selected.lines.map((line) => line.itemId) : [])
  // The chosen order opens under the list, out of sight under a long one (shared/ui/stackedForm.ts).
  const listRef = useRef<HTMLElement>(null)
  const detailRef = useRef<HTMLElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const wanted = useRef<string | null>(null)
  const shownId = selected?.purchaseOrderId
  useEffect(() => {
    if (!shownId || wanted.current !== shownId) return
    wanted.current = null
    showDetail(detailRef.current)
  }, [shownId])
  const actions = selected ? orderActions(selected) : null
  const approval = selected ? approvalState(selected) : 'none'
  const returnable = selected ? returnChoices(selected, stock) : []
  const codes = new Map(items.map((item) => [item.itemId, item.itemCode]))
  const choices = pickableItems(items)
  const suppliersQuery = useSuppliersQuery(projectId)
  const listed = suppliersQuery.data ?? []
  const usedNames = useOrderSupplierNamesQuery(projectId, suppliersQuery.isSuccess && listed.length === 0).data ?? []
  const suppliers = supplierChoices(listed, usedNames)
  const chosen = findSupplier(listed, form.supplierName)
  const supplierNote = supplierProblem(listed, form.supplierName)
  const arrival = chosen?.active ? leadTimeDate(today, chosen) : null
  const contact = selected ? findSupplier(listed, selected.supplierName)?.contact : null
  const itemById = new Map(items.map((item) => [item.itemId, item]))
  const updateItem = useUpdateItemMutation()
  const [costNote, setCostNote] = useState<{ error: boolean; text: string } | null>(null)
  const [dates, setDates] = useState<DatesForm | null>(null)
  const [datesError, setDatesError] = useState<string | null>(null)
  const [returning, setReturning] = useState<ReturnForm | null>(null)
  const [returnError, setReturnError] = useState<string | null>(null)
  const [returnRequestId, setReturnRequestId] = useState(newRequestId)
  // The NCR list can arrive after the return form opened; until the user picks, the linked NCR is the choice (PO42).
  const [returnNcrPicked, setReturnNcrPicked] = useState(false)
  const returnNcrId = returning && !returnNcrPicked && !returning.nonconformityId ? linkedNcrId : returning?.nonconformityId ?? ''
  const [crediting, setCrediting] = useState<CreditForm | null>(null)
  const [creditError, setCreditError] = useState<string | null>(null)
  const actionError = order.error ?? cancel.error ?? close.error ?? approve.error
  const saveError = formError
    ?? (create.isError ? errorMessage(create.error) : null)
    ?? (update.isError ? errorMessage(update.error) : null)

  function startNew() {
    setEditing(null)
    setForm(EMPTY_ORDER_FORM)
    setFormError(null)
    create.reset()
    update.reset()
  }

  function select(one: PurchaseOrderDto) {
    wanted.current = one.purchaseOrderId
    // Already open: it will not be drawn again, so go to it now.
    if (one.purchaseOrderId === selectedId) showDetail(detailRef.current)
    setSelectedId(one.purchaseOrderId)
    setReceiving(null)
    setChecking(null)
    setCostNote(null)
    setDates(null)
    setReturning(null)
    setCrediting(null)
    order.reset()
    cancel.reset()
    close.reset()
    approve.reset()
  }

  function setLine(index: number, patch: Partial<OrderLineForm>) {
    setForm((current) => ({ ...current, lines: current.lines.map((line, at) => (at === index ? { ...line, ...patch } : line)) }))
  }

  const keys = useLineKeys<HTMLFieldSetElement>((at) => addLine(at + 1))

  function addLine(at: number) {
    setForm((current) => ({ ...current, lines: [...current.lines.slice(0, at), EMPTY_LINE, ...current.lines.slice(at)] }))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    // A name from the supplier list goes with that supplier's id, so the order keeps pointing at it after a rename (PO20a).
    const payload = orderPayload(projectId, form, (itemId) => codes.get(itemId) ?? itemId, chosen?.supplierId)
    setFormError(payload.error)
    if (!payload.input) return
    const onSuccess = (saved: PurchaseOrderDto) => {
      setSelectedId(saved.purchaseOrderId)
      startNew()
    }
    if (editing) update.mutate({ purchaseOrderId: editing.purchaseOrderId, input: payload.input }, { onSuccess })
    else create.mutate(payload.input, { onSuccess })
  }

  async function end(kind: 'cancel' | 'close', one: PurchaseOrderDto) {
    const reason = await askText({ message: t(kind === 'cancel' ? 'Why is {number} cancelled?' : 'Why is the rest of {number} not coming?', { number: one.orderNumber }),
      action: t(kind === 'cancel' ? 'Cancel the order' : 'Close the order'), danger: true })
    if (!reason?.trim()) return
    const mutation = kind === 'cancel' ? cancel : close
    mutation.mutate({ purchaseOrderId: one.purchaseOrderId, reason: reason.trim() })
  }

  /** Takes a received line's price as the item's unit cost, by hand (PO15); finished runs keep the costs they had. */
  async function takeAsCost(cost: { itemId: string; itemCode: string; from: number | null; to: number }) {
    const was = cost.from == null ? t('no unit cost') : formatQty(cost.from)
    if (!await askConfirm({ message: t("Set {item}'s unit cost from {from} to {to}? Finished runs keep the costs they had.", { item: cost.itemCode, from: was, to: formatQty(cost.to) }), action: t('Set unit cost') })) return
    setCostNote(null)
    updateItem.mutate({ itemId: cost.itemId, projectId, unitCost: cost.to }, {
      onSuccess: () => setCostNote({ error: false, text: t("{item}'s unit cost is now {cost}.", { item: cost.itemCode, cost: formatQty(cost.to) }) }),
      onError: (error) => setCostNote({ error: true, text: errorMessage(error, t('The unit cost was not changed.')) }),
    })
  }

  /** Stock received on the order goes back to the supplier (PO26), replaced on it unless it is closed (PO46). */
  function startReturn() {
    setReturning(returnForm(returnable, linkedNcrId, selected?.status !== 'closed'))
    setReturnNcrPicked(false)
    setReturnError(null)
    setReturnRequestId(newRequestId())
    giveBack.reset()
  }

  function submitReturn(event: FormEvent) {
    event.preventDefault()
    if (!selected || !returning) return
    const submitted = returning
    const submittedRequestId = returnRequestId
    const payload = returnPayload(returnable, { ...submitted, nonconformityId: returnNcrId }, submittedRequestId)
    setReturnError(payload.error)
    // The same requestId goes again after an unconfirmed answer, so a retry cannot send stock back twice.
    if (payload.input) giveBack.mutate({ purchaseOrderId: selected.purchaseOrderId, input: payload.input }, { onSuccess: () => {
      setReturning((current) => current === submitted ? null : current)
      const nextRequestId = newRequestId()
      setReturnRequestId((current) => current === submittedRequestId ? nextRequestId : current)
    } })
  }

  /** What the supplier credited for a return is kept once (PO47). */
  function startCredit(one: PurchaseReturnDto) {
    if (!selected) return
    setCrediting(creditForm(selected, one))
    setCreditError(null)
    credit.reset()
    changeCredit.reset()
  }

  function submitCredit(event: FormEvent) {
    event.preventDefault()
    if (!selected || !crediting) return
    const submitted = crediting
    const payload = creditPayload(submitted)
    setCreditError(payload.error)
    if (!payload.input) return
    const target = { purchaseOrderId: selected.purchaseOrderId, returnId: submitted.returnId }
    const onSuccess = () => setCrediting((current) => {
      if (current === submitted) return null
      // The first credit is now recorded. Keep newer input as a change, which requires its own reason.
      return !submitted.change && current?.returnId === submitted.returnId ? { ...current, change: true } : current
    })
    // A kept credit changes with its reason (PO52); the same credit sent again after an unconfirmed answer is kept once.
    if (submitted.change) {
      changeCredit.mutate({ ...target, input: { ...payload.input, reason: payload.input.reason ?? '' } }, { onSuccess })
    } else credit.mutate({ ...target, input: payload.input }, { onSuccess })
  }

  /** A kept credit that was not given after all is withdrawn, so the return is owed again (PO52). */
  function withdrawCredit() {
    if (!selected || !crediting) return
    const submitted = crediting
    const payload = withdrawPayload(submitted)
    setCreditError(payload.error)
    if (payload.input) {
      changeCredit.mutate({ purchaseOrderId: selected.purchaseOrderId, returnId: submitted.returnId, input: payload.input },
        { onSuccess: () => setCrediting((current) => current === submitted ? null : current) })
    }
  }

  /** The expected dates of an order being received move with a reason (PO22). */
  function startDates(one: PurchaseOrderDto) {
    setDates(datesForm(one))
    setDatesError(null)
    changeDates.reset()
  }

  function submitDates(event: FormEvent) {
    event.preventDefault()
    if (!selected || !dates) return
    const submitted = dates
    const payload = datesPayload(selected, submitted)
    setDatesError(payload.error)
    if (payload.input) changeDates.mutate({ purchaseOrderId: selected.purchaseOrderId, input: payload.input }, {
      onSuccess: () => setDates((current) => current === submitted ? null : current),
    })
  }

  function startReceive(one: PurchaseOrderDto) {
    setReceiving(receiveForm(one))
    setReceiveError(null)
    setRequestId(newRequestId())
    receive.reset()
  }

  function setReceiveRow(index: number, patch: Partial<ReceiveLineForm>) {
    setReceiving((current) => current && current.map((row, at) => (at === index ? { ...row, ...patch } : row)))
  }

  function submitReceive(event: FormEvent) {
    event.preventDefault()
    if (!selected || !receiving) return
    const submitted = receiving
    const submittedRequestId = requestId
    const payload = receivePayload(selected, submitted, submittedRequestId)
    setReceiveError(payload.error)
    // The same requestId goes again after an unconfirmed answer, so a retry cannot receive twice.
    if (payload.input) receive.mutate({ purchaseOrderId: selected.purchaseOrderId, input: payload.input }, { onSuccess: () => {
      setReceiving((current) => current === submitted ? null : current)
      const nextRequestId = newRequestId()
      setRequestId((current) => current === submittedRequestId ? nextRequestId : current)
    } })
  }

  return <div className="ui-split ui-split--side-320" data-list-form="899">
    <section ref={listRef} className="ui-scroll-x">
      <button type="button" data-stacked-only onClick={() => showForm(formRef.current)}>{t('New purchase order')}</button>
      <LocationOptions projectId={projectId} />
      <h2>{t('Purchase orders')}</h2>
      <p className="inspector-hint">{t('What is bought from suppliers. Ordering fixes the lines; what arrives is received into stock line by line.')}</p>
      <PurchaseApprovalLimit projectId={projectId} />
      <label className="ui-caption">{t('Status')}{' '}
        <select aria-label={t('Purchase order status')} value={status} onChange={(event) => setStatus(event.target.value as '' | PurchaseOrderStatus)}>
          <option value="">{t('all')}</option>
          {PURCHASE_STATUSES.map((one) => <option key={one} value={one}>{nameOf('purchaseOrderStatus', one)}</option>)}
        </select>
      </label>{' '}
      <SearchBox label={t('Search purchase orders')} placeholder={t('number, supplier or item')} search={search} />
      {query.isPending && <LoadingState message={t('Loading purchase orders...')} />}
      {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load the purchase orders.'))}</p>}
      {query.isSuccess && shown.length === 0 && <EmptyState message={search.text ? t('No purchase orders match.')
        : status ? t('No purchase orders {status}.', { status: nameOf('purchaseOrderStatus', status) }) : t('No purchase orders.')}>
        {(status || search.text) && <button type="button" onClick={() => { setStatus(''); search.clear() }}>{t('Clear the filter')}</button>}
      </EmptyState>}
      {shown.length > 0 && <table aria-label={t('Purchase orders')} data-width="full">
        <thead><tr><th>{t('Number')}</th><th>{t('Supplier')}</th><th>{t('Status')}</th><th>{t('Lines')}</th><th>{t('Expected')}</th></tr></thead>
        <tbody>{shown.map((one) => <tr key={one.purchaseOrderId} data-row={one.purchaseOrderId} style={{ fontWeight: one.purchaseOrderId === selectedId ? 600 : 400 }}>
          <td><button type="button" className="ui-nowrap-text" onClick={() => select(one)}>{one.orderNumber}</button></td>
          <td>{one.supplierName}</td>
          <td><StatusBadge kind="purchaseOrder" status={one.status} /></td>
          <td>{one.lines.length}</td>
          <td>{one.expectedDate ?? '—'}{isLate(one, today) && <span className="ui-warning"> {t('· late')}</span>}</td>
        </tr>)}</tbody>
      </table>}
      <MoreRows query={query} shown={shown.length} />
      {selectedQuery.isError && <p role="alert">{errorMessage(selectedQuery.error, t('Could not load the purchase order.'))}</p>}

      {selected && actions && <section ref={detailRef} aria-label={t('Purchase order {orderNumber}', { orderNumber: selected.orderNumber })} className="ui-detail">
        <button type="button" data-back onClick={() => showRow(listRef.current, selected.purchaseOrderId)}>{t('Back to the list')}</button>
        <h3>{selected.orderNumber} · {selected.supplierName} · {nameOf('purchaseOrderStatus', selected.status)}</h3>
        {contact && <p className="inspector-hint">{t('Contact: {contact}', { contact })}</p>}
        {selected.deliverTo && <p className="inspector-hint">{t('Deliver to {place}', { place: selected.deliverTo })}</p>}
        {approval === 'needed' && <p role="note" className="ui-warning ui-caption">{approvalNote(selected)}</p>}
        {approval === 'approved' && <p className="inspector-hint">{approvedText(selected)}</p>}
        {selected.endReason && <p className="inspector-hint">{t('{status} by {name}', { status: nameOf('purchaseOrderStatus', selected.status), name: selected.endedBy ?? '' })}: {selected.endReason}</p>}
        {isLate(selected, today) && <p role="note" className="ui-warning ui-caption">
          {t('Expected {date}; not everything has arrived.', { date: selected.expectedDate ?? '' })}
        </p>}
        <ul aria-label={t('Order lines')} className="ui-list ui-tight">
          {selected.lines.map((line) => {
            const cost = costSuggestion(line, itemById.get(line.itemId))
            return <li key={line.lineId}>{lineText(line)}{linePriceText(line)}
              {cost && <>{' '}
                <button type="button" disabled={updateItem.isPending} aria-label={t("Use {to} as {itemCode}'s unit cost", { to: formatQty(cost.to), itemCode: cost.itemCode })}
                  onClick={() => void takeAsCost(cost)}>{t('Use as unit cost')}</button>
              </>}
            </li>
          })}
        </ul>
        {costNote && <p role={costNote.error ? 'alert' : 'status'} className="ui-mb6 ui-caption">{costNote.text}</p>}
        {orderValueText(selected) && <p aria-label={t('Order value')} className="ui-mb6 ui-caption">{orderValueText(selected)}</p>}
        <div className="ui-wrap-row">
          {actions.edit && <button type="button" onClick={() => { setEditing(selected); setForm(orderForm(selected)); setFormError(null); showForm(formRef.current) }}>{t('Edit')}</button>}
          {approval === 'needed' && canApprove(selected, me, owner) && <button type="button" disabled={approve.isPending}
            onClick={() => approve.mutate(selected.purchaseOrderId)}>{t('Approve')}</button>}
          {actions.order && approval !== 'needed' && <button type="button" disabled={order.isPending}
            onClick={() => order.mutate(selected.purchaseOrderId)}>{nameOf('purchaseAction', 'Order')}</button>}
          {actions.receive && <button type="button" onClick={() => startReceive(selected)}>{t('Receive')}</button>}
          {actions.receive && <button type="button" onClick={() => startDates(selected)}>{t('Change dates')}</button>}
          {returnable.length > 0 && <button type="button" onClick={startReturn}>{t('Return to supplier')}</button>}
          {actions.close && <button type="button" disabled={close.isPending} onClick={() => void end('close', selected)}>{t('Close')}</button>}
          {actions.cancel && <button type="button" disabled={cancel.isPending} onClick={() => void end('cancel', selected)}>{t('Cancel order')}</button>}
          <Link to={`/projects/${encodeURIComponent(projectId)}/purchase-orders/${encodeURIComponent(selected.purchaseOrderId)}/print`}>{t('Print')}</Link>
        </div>
        {actionError && <p role="alert">{errorMessage(actionError)}</p>}
        {receiving && <form aria-label={t('Receive')} onSubmit={submitReceive}>
          <table aria-label={t('Lines to receive')} data-width="full" data-gap="above">
            <thead><tr><th>{t('Item')}</th><th>{t('Receive')}</th><th>{t('Location')}</th><th>{t('LOT')}</th><th>{t('Expiry')}</th></tr></thead>
            <tbody>{receiving.map((row, index) => {
              const line = selected.lines.find((one) => one.lineId === row.lineId)
              if (!line) return null
              return <tr key={row.lineId}>
                <td>{line.itemCode} ({t('{quantity} left', { quantity: formatQty(line.remainingQuantity) })})</td>
                <td><input aria-label={t('Receive {itemCode}', { itemCode: line.itemCode })} type="number" min="0" step="any" value={row.quantity} data-width="compact"
                  onChange={(event) => setReceiveRow(index, { quantity: event.target.value })} /></td>
                <td><input aria-label={t('Location for {itemCode}', { itemCode: line.itemCode })} list={LOCATION_OPTIONS_ID} maxLength={100} value={row.location}
                  onChange={(event) => setReceiveRow(index, { location: event.target.value })} /></td>
                <td>{line.lotTracked ? <input aria-label={t('LOT for {itemCode}', { itemCode: line.itemCode })} maxLength={100} value={row.lotNo}
                  onChange={(event) => setReceiveRow(index, { lotNo: event.target.value })} /> : '—'}</td>
                <td>{line.lotTracked ? <input aria-label={t('Expiry for {itemCode}', { itemCode: line.itemCode })} type="date" value={row.expiryDate}
                  onChange={(event) => setReceiveRow(index, { expiryDate: event.target.value })} /> : '—'}</td>
              </tr>
            })}</tbody>
          </table>
          <div className="ui-actions">
            <button type="submit" disabled={receive.isPending}>{receive.isPending ? t('Saving...') : t('Save receipt')}</button>
            <button type="button" onClick={() => setReceiving(null)}>{t('Close form')}</button>
          </div>
          {receiveError && <p role="alert">{receiveError}</p>}
          {receive.isError && <p role="alert">{errorMessage(receive.error, t('The receipt was refused.'))}</p>}
        </form>}
        {returning && <form aria-label={t('Return to supplier')} onSubmit={submitReturn} className="ui-subform ui-subform--wide">
          <label>{nameOf('purchaseColumn', 'Line')}<select value={returning.lineId} onChange={(event) => {
            const choice = returnable.find((one) => one.lineId === event.target.value)
            setReturning({ ...returning, lineId: event.target.value, inventoryId: choice?.records[0]?.inventoryId ?? '' })
          }}>
            {returnable.map((one) => <option key={one.lineId} value={one.lineId}>{one.itemCode} ({t('{quantity} can go back', { quantity: formatQty(one.open) })})</option>)}
          </select></label>
          <label>{t('From stock')}<select value={returning.inventoryId} onChange={(event) => setReturning({ ...returning, inventoryId: event.target.value })}>
            {(returnable.find((one) => one.lineId === returning.lineId)?.records ?? [])
              .map((row) => <option key={row.inventoryId} value={row.inventoryId}>{stockChoiceText(row)}</option>)}
          </select></label>
          <label>{t('Return quantity')}<input type="number" min="0" step="any" value={returning.quantity}
            onChange={(event) => setReturning({ ...returning, quantity: event.target.value })} /></label>
          <label>{t('Return reason')}<input value={returning.reason} maxLength={500}
            onChange={(event) => setReturning({ ...returning, reason: event.target.value })} /></label>
          {ncrChoices && ncrChoices.length > 0 && <label>{t('For NCR')}<select value={returnNcrId}
            onChange={(event) => { setReturnNcrPicked(true); setReturning({ ...returning, nonconformityId: event.target.value }) }}>
            <option value="">{t('None')}</option>
            {ncrChoices.map((one) => <option key={one.nonconformityId} value={one.nonconformityId}>{ncrChoiceText(one)}</option>)}
          </select></label>}
          {linkedNcr && ncrChoices && !linkedNcrId && <p role="note" aria-label={t('NCR')} className="inspector-hint ui-flush">
            {t('{ncrNo} is not an open NCR with Return to supplier saved, so this return will not name it.', { ncrNo: linkedNcr.ncrNo })}
          </p>}
          <label><input type="checkbox" checked={returning.replacement} disabled={selected.status === 'closed'}
            onChange={(event) => setReturning({ ...returning, replacement: event.target.checked })} /> {t('Replace on this order')}</label>
          {selected.status === 'closed'
            ? <p role="note" aria-label={t('Replacement')} className="inspector-hint ui-flush">
              {t('{orderNumber} is closed, so a replacement is ordered anew.', { orderNumber: selected.orderNumber })}
            </p>
            : returning.replacement && <p className="inspector-hint ui-flush">
              {t('It is to come again on {order} and counts as on order until it has.', { order: selected.orderNumber })}
            </p>}
          <div className="ui-flex-row">
            <button type="submit" disabled={giveBack.isPending}>{giveBack.isPending ? t('Saving...') : t('Save return')}</button>
            <button type="button" onClick={() => setReturning(null)}>{t('Close return')}</button>
          </div>
          {returnError && <p role="alert">{returnError}</p>}
          {giveBack.isError && <p role="alert">{errorMessage(giveBack.error, t('The return was refused.'))}</p>}
        </form>}
        {(selected.returns ?? []).length > 0 && <ul aria-label={t('Returns')} className="ui-list ui-loose ui-caption">
          {(selected.returns ?? []).map((one) => <li key={one.returnId}>{returnText(one)}{creditText(selected, one)}
            {owedQuantity(selected, one) > 0 && <>{' '}
              <button type="button" onClick={() => startCredit(one)}>{t('Record credit')}</button>
            </>}
            {one.creditedAt && <>{' '}
              <button type="button" onClick={() => startCredit(one)}>{t('Change credit')}</button>
            </>}
            {(one.creditChanges ?? []).length > 0 && <ul aria-label={t('Credit changes')} className="ui-list ui-tight">
              {(one.creditChanges ?? []).map((change) => <li key={change.changedAt}>{creditChangeText(change)}</li>)}
            </ul>}
          </li>)}
        </ul>}
        {orderCreditText(selected) && <p aria-label={t('Credit due')} className="ui-mb6 ui-caption">{orderCreditText(selected)}</p>}
        {crediting && <form aria-label={crediting.change ? t('Change credit') : t('Record credit')} onSubmit={submitCredit}
          className="ui-subform">
          <label>{t('Amount credited')}<input type="text" inputMode="decimal" value={crediting.amount}
            onChange={(event) => setCrediting({ ...crediting, amount: event.target.value, amountWarning: undefined })} /></label>
          {crediting.amountWarning && <p role="alert" className="ui-flush">{crediting.amountWarning}</p>}
          <label>{t('Credit note')}<input value={crediting.creditNote} maxLength={100}
            onChange={(event) => setCrediting({ ...crediting, creditNote: event.target.value })} /></label>
          {crediting.change && <label>{t('Change reason')}<input value={crediting.reason} maxLength={500}
            onChange={(event) => setCrediting({ ...crediting, reason: event.target.value })} /></label>}
          <div className="ui-flex-row">
            <button type="submit" disabled={credit.isPending || changeCredit.isPending}>
              {credit.isPending || changeCredit.isPending ? t('Saving...') : t('Save credit')}
            </button>
            {(selected.returns ?? []).some((one) => one.returnId === crediting.returnId && one.creditedAt) && <button type="button"
              disabled={changeCredit.isPending} onClick={withdrawCredit}>{t('Withdraw credit')}</button>}
            <button type="button" onClick={() => setCrediting(null)}>{t('Close credit')}</button>
          </div>
          {creditError && <p role="alert">{creditError}</p>}
          {credit.isError && <p role="alert">{errorMessage(credit.error, t('The credit was refused.'))}</p>}
          {changeCredit.isError && <p role="alert">{errorMessage(changeCredit.error, t('The change was refused.'))}</p>}
        </form>}
        {dates && <form aria-label={t('Change dates')} onSubmit={submitDates} className="ui-subform">
          <label>{t('Order expected')}<input type="date" value={dates.expectedDate}
            onChange={(event) => setDates({ ...dates, expectedDate: event.target.value })} /></label>
          {dates.lines.map((row, index) => <label key={row.lineId}>{t('{item} expected', { item: row.itemCode })}<input type="date" value={row.expectedDate}
            onChange={(event) => setDates({ ...dates, lines: dates.lines.map((one, at) => (at === index ? { ...one, expectedDate: event.target.value } : one)) })} />
          </label>)}
          <label>{t('Reason')}<input value={dates.reason} maxLength={500} onChange={(event) => setDates({ ...dates, reason: event.target.value })} /></label>
          <div className="ui-flex-row">
            <button type="submit" disabled={changeDates.isPending}>{changeDates.isPending ? t('Saving...') : t('Save dates')}</button>
            <button type="button" onClick={() => setDates(null)}>{t('Close dates')}</button>
          </div>
          {datesError && <p role="alert">{datesError}</p>}
          {changeDates.isError && <p role="alert">{errorMessage(changeDates.error, t('The dates were not changed.'))}</p>}
        </form>}
        {(selected.dateChanges ?? []).length > 0 && <ul aria-label={t('Date changes')} className="ui-list ui-loose ui-caption">
          {(selected.dateChanges ?? []).map((one) => <li key={one.changeId}>{dateChangeText(one)}</li>)}
        </ul>}
        {selected.receipts.length > 0 && <ul aria-label={t('Receipts')} className="ui-list ui-loose">
          {selected.receipts.map((one) => {
            // A LOT with receipt checks to do opens them here, as Add Stock does (docs/domain/inspection-standard.md).
            const lot = receiptLot(one, selected.lines.find((line) => line.lineId === one.lineId), stock)
            return <li key={one.receiptId}>{receiptText(one)}
              {lot && receiptChecklist(standards, lot.itemId, []).length > 0 && <>{' '}
                <button type="button" aria-label={t('Receipt checks for LOT {lotNo}', { lotNo: lot.lotNo })} onClick={() => setChecking(lot)}>{t('Receipt checks')}</button>
              </>}
            </li>
          })}
        </ul>}
        {selected.receipts.length > 0 && <PurchaseCostsPanel key={`costs-${selected.purchaseOrderId}`} projectId={projectId} order={selected} />}
        {checking && <ReceivedLotChecks key={checking.lotId} projectId={projectId} lot={checking}
          itemLabel={(itemId) => codes.get(itemId) ?? itemId} stock={stock} onClose={() => setChecking(null)} />}
      </section>}
    </section>

    <form ref={formRef} onSubmit={submit} aria-label={editing ? t('Edit {orderNumber}', { orderNumber: editing.orderNumber }) : t('New purchase order')}
      className="ui-stack">
      <h2>{editing ? t('Edit {orderNumber}', { orderNumber: editing.orderNumber }) : t('New purchase order')}</h2>
      <label>{t('Supplier')}<input value={form.supplierName} maxLength={100} list="purchase-supplier-options"
        onChange={(event) => setForm({ ...form, supplierName: event.target.value })} /></label>
      <datalist id="purchase-supplier-options">{suppliers.map((one) => <option key={one} value={one} />)}</datalist>
      {supplierNote && <p role="note" className="ui-flush ui-caption ui-warning">{supplierNote}</p>}
      {arrival && chosen && arrival !== form.expectedDate && <button type="button" onClick={() => setForm({ ...form, expectedDate: arrival })}>
        {t('Expect by {date} (lead time {lead})', { date: arrival, lead: leadTimeText(chosen.leadTimeDays) })}
      </button>}
      <label>{t('Expected')}<input type="date" value={form.expectedDate} onChange={(event) => setForm({ ...form, expectedDate: event.target.value })} /></label>
      <label>{t('Deliver to')}<input value={form.deliverTo ?? ''} maxLength={100} list={LOCATION_OPTIONS_ID} placeholder={t('where it is to arrive')}
        onChange={(event) => setForm({ ...form, deliverTo: event.target.value })} /></label>
      <fieldset ref={keys.box} onKeyDown={keys.onKeyDown} className="ui-grid">
        <legend>{t('Lines (quantity and price per each item\'s stock unit)')}</legend>
        {form.lines.map((line, index) => <div key={index}
          className="ui-order-line">
          <select data-line={index} data-cell="item" aria-label={t('Line {index} item', { index: index + 1 })} value={line.itemId} onChange={(event) => setLine(index, { itemId: event.target.value })}>
            <option value="">{t('Choose an item')}</option>
            {choices.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
          </select>
          <input data-line={index} data-cell="quantity" aria-label={t('Line {index} quantity', { index: index + 1 })} type="number" min="0" step="any" value={line.quantity}
            onChange={(event) => setLine(index, { quantity: event.target.value })} />
          <input data-line={index} data-cell="price" aria-label={t('Line {index} unit price', { index: index + 1 })} type="number" min="0" step="any" placeholder={t('price')} value={line.unitPrice ?? ''}
            onChange={(event) => setLine(index, { unitPrice: event.target.value })} />
          <button type="button" aria-label={t('Remove line {index}', { index: index + 1 })} disabled={form.lines.length === 1}
            onClick={() => {
              setForm((current) => ({ ...current, lines: current.lines.filter((_, at) => at !== index) }))
              keys.focusLine(Math.min(index, form.lines.length - 2))
            }}>×</button>
          {line.expectedDate !== undefined && <label className="ui-order-line__day">{t('Line {index} expected', { index: index + 1 })}
            <input type="date" data-line={index} data-cell="due" value={line.expectedDate} onChange={(event) => setLine(index, { expectedDate: event.target.value })} /></label>}
        </div>)}
        <button type="button" onClick={() => { addLine(form.lines.length); keys.focusLine(form.lines.length) }}>{t('Add line')}</button>
        <p className="inspector-hint ui-flush">{t(LINE_KEYS)}</p>
        <PasteLines key={editing?.purchaseOrderId ?? 'new'} room={MOST_LINES - withPasted(form.lines, []).length}
          context={{ items: items.map((item) => ({ ...item, active: isActiveItem(item) })), customerCodes: [], from: localToday(new Date()), notBefore: false,
            taken: new Set(form.lines.map((line) => line.itemId).filter(Boolean)) }}
          blankPrice={t('A blank price stays blank.')}
          onLines={(pasted, left) => {
            const kept = withPasted(form.lines, []).length
            setForm((current) => ({ ...current, lines: withPasted(current.lines, pasted) }))
            if (left === 0) keys.focusLine(kept, 'quantity')
          }} />
      </fieldset>
      <label>{t('Note')}<input value={form.note} maxLength={500} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
      {saveError && <p role="alert">{saveError}</p>}
      <button type="submit" disabled={create.isPending || update.isPending}>{editing ? t('Save draft') : t('Save as draft')}</button>
      {editing && <button type="button" onClick={startNew}>{t('Stop editing')}</button>}
    </form>
  </div>
}
