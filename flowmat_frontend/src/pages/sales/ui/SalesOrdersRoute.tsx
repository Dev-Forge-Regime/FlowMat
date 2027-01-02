import { useEffect, useState, type FormEvent, useRef } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { linkQuote, useOpportunityQuery } from '../../../entities/crm/api/useCrm'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { usePastPricesQuery, useSalesPricesQuery, useSalesPriceTiersQuery } from '../../../entities/sales/api/useSalesPrices'
import { useCustomerItemCodesQuery } from '../../../entities/sales/api/useCustomerItemCodes'
import { customerItemText } from '../../../shared/lib/customerItem'
import { nextDue } from '../model/dueDateModel'
import { withItem } from '../model/customerCodeModel'
import { fillListed, listedFor, type Listed } from '../model/listedPriceModel'
import { firstGoneLine, goneItems, pastPricesOf, reorderForm } from '../model/reorderModel'
import { editionAllows, useProjectEditionQuery } from '../../../entities/project/api/useProjectEdition'
import {
  fetchCreditCheck, fetchSalesOrder, useListedSalesOrderQuery, useOpenWorkOrdersQuery, useSalesOrderMutations, useSalesOrderPagesQuery, type CreditCheckDto, type SalesOrderDto,
} from '../../../entities/sales/api/useSalesOrders'
import { t } from '../../../shared/i18n/t'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { OpenWorkOrdersChoice } from './OpenWorkOrdersChoice'
import { OrderPlanPanel } from './OrderPlanPanel'
import { OrderPurchasePanel } from './OrderPurchasePanel'
import { PastPrices } from './PastPrices'
import { PlanSuggestionsPanel } from './PlanSuggestionsPanel'
import { SalesMarginPanel } from './SalesMarginPanel'
import { PriceChangePanel } from './PriceChangePanel'
import { PriceListPanel } from './PriceListPanel'
import { DueDatesPanel } from './DueDatesPanel'
import { CustomerCodeEntry } from './CustomerCodeEntry'
import { CustomerCodesPanel } from './CustomerCodesPanel'
import { ReservePanel } from './ReservePanel'
import { ReturnPanel } from './ReturnPanel'
import { ShipDatesPanel } from './ShipDatesPanel'
import { ShipPanel } from './ShipPanel'
import { formatQty } from '../../../shared/lib/formatQty'
import { won } from '../../billing/model/billingModel'
import { quoteLinesFrom } from '../../crm/model/crmModel'
import {
  EMPTY_LINE,
  emptySalesOrderForm,
  formTotal,
  lineValue,
  localToday,
  MOST_LINES,
  salesOrderForm,
  salesOrderPayload,
  statusText,
  withPasted,
  type SalesLineForm,
  type SalesOrderForm,
} from '../model/salesOrderModel'
import { hasOpenWorkOrders, stillChosen } from '../model/openWorkOrders'
import './sales.css'
import { PasteLines } from '../../../shared/ui/PasteLines'
import { LINE_KEYS, useLineKeys } from '../../../shared/ui/lineKeys'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { showForm, showRow } from '../../../shared/ui/stackedForm'
import { statusTone } from '../../../shared/ui/statusTone'
import { EmptyState, LoadingState } from '../../../shared/ui/States'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'

const isSold = (item: { itemStatus?: string | null }) => !item.itemStatus || item.itemStatus === 'active'

/**
 * Quotes and sales orders (docs/architecture/adr/ADR-053-sales-orders.md). A quote is written for an active customer and changed
 * whole; confirmed, it becomes an order under the same number and its lines stay. A quote or an order is cancelled with a reason.
 */
export function SalesOrdersRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const edition = useProjectEditionQuery(projectId)
  const [status, setStatus] = useState('')
  const [search, setSearch] = useSearchParams()
  // Opened from the day's work with one order to find (ADR-111).
  const finding = useSearchText(search.get('q') ?? '')
  // Filtered and paged on the server: an order not on a loaded page is still found (docs/architecture/adr/ADR-103-list-paging.md).
  const query = useSalesOrderPagesQuery(projectId, { ...(status ? { status } : {}), ...(finding.text ? { q: finding.text } : {}) })
  const partnersQuery = usePartnersQuery(projectId)
  const partners = (partnersQuery.data ?? []).filter((one) => one.active)
  const customers = partners.filter((one) => one.customer)
  const allItems = useItemsQuery(projectId).data
  const items = (allItems ?? []).filter(isSold)
  const itemIds = new Set((allItems ?? []).map((item) => item.itemId))
  const { create, update, confirm, cancel, close, reopen } = useSalesOrderMutations(projectId)
  const [open, setOpen] = useState<SalesOrderDto | null>(null)
  // The earlier order a new quote was started from (ADR-118).
  const [again, setAgain] = useState<SalesOrderDto | null>(null)
  const gone = goneItems(again, allItems)
  // Opened from a deal (ADR-060 decisions 5 and 8): its customer is chosen, its lines are copied, and the quote saved is linked
  // back to it once.
  const fromDeal = search.get('opportunity')
  const handed = useLocation().state as { quoteLines?: SalesLineForm[] } | null
  const dealLines = fromDeal ? handed?.quoteLines : undefined
  const client = useQueryClient()
  const [linkedTo, setLinkedTo] = useState<string | null>(null)
  const [form, setForm] = useState<SalesOrderForm>(() => {
    const empty = emptySalesOrderForm(localToday(new Date()))
    return { ...empty, partnerId: search.get('partner') ?? '', lines: dealLines?.length ? dealLines.map((line) => ({ ...line })) : empty.lines }
  })
  const [dirty, setDirty] = useState(false)
  // A day for each line (ADR-120), asked for only when wanted; shown when a line has one.
  const [byLine, setByLine] = useState(false)
  const ownDates = byLine || form.lines.some((line) => line.dueDate)
  // Read by id too, so that the screen opened by its address has the deal's customer and lines.
  const deal = useOpportunityQuery(projectId, fromDeal)
  const foreign = Boolean(deal.data) && deal.data?.projectId !== projectId
  const dealGone = foreign || [403, 404].includes(errorStatus(deal.error) ?? 0)
  const dealShown = foreign ? undefined : deal.data
  // Filled once, and never over what was typed or an order that is open.
  const filled = useRef<string | null>(null)
  const wasHanded = Boolean(dealLines?.length)
  useEffect(() => {
    if (!fromDeal || filled.current === fromDeal || open || dirty) return
    if (dealGone) {
      filled.current = fromDeal
      setForm(emptySalesOrderForm(localToday(new Date())))
    } else if (dealShown) {
      filled.current = fromDeal
      setForm((now) => ({ ...now, partnerId: dealShown.partnerId,
        lines: wasHanded || !dealShown.lines.length ? now.lines : quoteLinesFrom(dealShown) }))
    }
  }, [fromDeal, dealGone, dealShown, open, dirty, wasHanded])
  const [formError, setFormError] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [closeReason, setCloseReason] = useState('')
  // A confirm refused for the customer's credit limit (ADR-071): the numbers, and why it is confirmed anyway.
  const [credit, setCredit] = useState<CreditCheckDto | null>(null)
  const [creditReason, setCreditReason] = useState('')
  // The work orders to cancel with the order (ADR-055 decision 7), none to begin with, and the ones that were.
  const [chosen, setChosen] = useState<string[]>([])
  const [cancelledWith, setCancelledWith] = useState<string[]>([])
  const orders = query.data?.pages.flatMap((page) => page.items) ?? []
  // Stacked (a phone), the form is below the list: the screen goes to it and back (shared/ui/stackedForm.ts).
  const listRef = useRef<HTMLElement>(null)
  const formRef = useRef<HTMLDivElement>(null)
  // The open order as it is now, on whichever page and whatever the filter; as it was opened until that is read.
  const openRow = open ? orders.find((one) => one.salesOrderId === open.salesOrderId) ?? open : undefined
  const current = useListedSalesOrderQuery(projectId, open?.salesOrderId ?? null, openRow).data ?? openRow ?? null
  const asksWorkOrders = Boolean(current && (open?.status === 'confirmed' || open?.status === 'closed') && editionAllows(edition.data, 'mes')
    && hasOpenWorkOrders(current))
  const openWorkOrders = useOpenWorkOrdersQuery(projectId, open?.salesOrderId ?? '', asksWorkOrders)
  const toCancel = asksWorkOrders ? stillChosen(openWorkOrders.data ?? [], chosen) : []
  const editable = !open || open.status === 'quote'
  // The customer's own prices (ADR-072): a line's item fills its price when the price is still empty.
  const priceQuery = useSalesPricesQuery(projectId, editable ? form.partnerId : '')
  const tierQuery = useSalesPriceTiersQuery(projectId, editable ? form.partnerId : '')
  const prices = priceQuery.data ?? []
  const tiers = tierQuery.data ?? []
  const customerCodes = useCustomerItemCodesQuery(projectId, editable ? form.partnerId : '').data ?? []
  const pastPrices = usePastPricesQuery(projectId, editable ? form.partnerId : '').data ?? []
  // A price that came from the list follows it as the customer, date, item or quantity changes (ADR-109); not before it is read.
  const listKey = JSON.stringify([again?.salesOrderId, form.partnerId, form.orderDate, form.lines.map((line) => [line.itemId, line.quantity])])
  useEffect(() => {
    if (!priceQuery.data || !tierQuery.data) return
    setForm((now) => {
      const lines = fillListed(now.lines, priceQuery.data, tierQuery.data, now.orderDate)
      return lines ? { ...now, lines } : now
    })
  }, [listKey, priceQuery.data, tierQuery.data])
  const mutations = [create, update, confirm, cancel, close, reopen]
  const busy = mutations.some((one) => one.isPending)
  const failed = mutations.find((one) => one.isError)
  const shownError = formError ?? (failed ? errorMessage(failed.error) : null)

  function start(order: SalesOrderDto | null) {
    setOpen(order)
    setForm(order ? salesOrderForm(order) : emptySalesOrderForm(localToday(new Date())))
    setAgain(null)
    setByLine(false)
    setDirty(false)
    setFormError(null)
    setReason('')
    setCloseReason('')
    setCredit(null)
    setCreditReason('')
    setChosen([])
    setCancelledWith([])
    mutations.forEach((one) => one.reset())
  }

  /** Chosen from the list: the form shows it, wherever the form stands. */
  function choose(order: SalesOrderDto | null) {
    start(order)
    showForm(formRef.current)
  }

  /** A new quote with what the order had; nothing is saved until the quote is. */
  function orderAgain(order: SalesOrderDto) {
    start(null)
    setForm(reorderForm(order, localToday(new Date()), partnersQuery.data ? customers : null))
    setAgain(order)
    setDirty(true)
    showForm(formRef.current)
  }

  /** Cancels or closes the open order, with the work orders chosen. */
  function end(how: typeof cancel, why: string) {
    if (!open) return
    const numbers = toCancel.map((one) => one.workOrderNumber ?? one.workOrderId)
    how.mutate({ salesOrderId: open.salesOrderId, expectedVersion: open.version, reason: why.trim(),
      cancelWorkOrderIds: toCancel.map((one) => one.workOrderId) }, { onSuccess: (order) => {
      start(order)
      setCancelledWith(numbers)
    } })
  }

  function change(next: SalesOrderForm) {
    setForm(next)
    setDirty(true)
  }

  function changeLine(at: number, patch: Partial<SalesLineForm>) {
    change({ ...form, lines: form.lines.map((line, i) => (i === at ? { ...line, ...patch } : line)) })
  }

  const keys = useLineKeys<HTMLDivElement>((at) => addLine(at + 1))

  function addLine(at: number) {
    change({ ...form, lines: [...form.lines.slice(0, at), { ...EMPTY_LINE }, ...form.lines.slice(at)] })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const stopped = firstGoneLine(form.lines, gone)
    if (stopped !== null) {
      setFormError(t('Line {n}: this item can no longer be sold. Choose another one or remove the line.', { n: stopped }))
      return
    }
    const payload = salesOrderPayload(form)
    setFormError(payload.error)
    if (!payload.input) return
    if (open) {
      update.mutate({ salesOrderId: open.salesOrderId, input: payload.input, expectedVersion: open.version }, { onSuccess: start })
    } else create.mutate(payload.input, { onSuccess: (made) => {
      start(made)
      if (!fromDeal || dealGone) return
      linkQuote(fromDeal, made.salesOrderId).then((deal) => {
        setLinkedTo(deal.opportunityNumber)
        setSearch({}, { replace: true })
        void client.invalidateQueries({ queryKey: ['opportunities', projectId] })
      }).catch((failure: unknown) => setFormError(errorMessage(failure)))
    } })
  }

  return <div className="sales-route app-page">
    <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
    <h1>{t('Sales orders')}</h1>
    {fromDeal && dealGone && <p role="alert">{t('This deal could not be found in this project.')}</p>}
    {fromDeal && deal.isError && !dealGone && <p role="alert">{errorMessage(deal.error, t('Could not load the deal.'))}</p>}
    {linkedTo && <p role="status">{t('The quote is linked to {number}.', { number: linkedTo })}{' '}
      <Link to={`/projects/${encodeURIComponent(projectId)}/crm`}>{t('Back to the deals')}</Link></p>}
    <p className="inspector-hint">{t('Write a quote for a customer and confirm it when they order; it keeps its number.')}{' '}
      <Link to={`/projects/${encodeURIComponent(projectId)}/partners`}>{t('Customers are kept under Partners.')}</Link></p>
    <div className="sales-layout" data-list-form="760">
      <section ref={listRef} aria-label={t('Sales order list')} className="ui-scroll-x">
        <button type="button" data-stacked-only onClick={() => choose(null)}>{t('New quote')}</button>
        {editionAllows(edition.data, 'mes') && <PlanSuggestionsPanel projectId={projectId} onOpen={(salesOrderId) => {
          fetchSalesOrder(salesOrderId).then(choose).catch((failure: unknown) => setFormError(errorMessage(failure)))
        }} />}
        <SalesMarginPanel projectId={projectId} />
        <label className="ui-caption">{t('Status')}{' '}
          <select aria-label={t('Sales order status')} value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">{t('all')}</option>
            {(['quote', 'confirmed', 'closed', 'cancelled'] as const).map((one) => <option key={one} value={one}>{statusText(one)}</option>)}
          </select>
        </label>{' '}
        <SearchBox label={t('Search sales orders')} placeholder={t('number, customer, reference or item')} search={finding} />
        {query.isPending && <LoadingState message={t('Loading sales orders...')} />}
        {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load the sales orders.'))}</p>}
        {query.isSuccess && orders.length === 0 && (status || finding.text
          ? <EmptyState message={t('No sales orders match.')}>
            <button type="button" onClick={() => { setStatus(''); finding.clear() }}>{t('Clear the filter')}</button>
          </EmptyState>
          : <EmptyState message={t('No quotes yet. Write the first one.')} />)}
        {orders.length > 0 && <table aria-label={t('Sales orders')} data-width="full" data-align="left">
          <thead><tr>
            <th>{t('Number')}</th><th>{t('Customer')}</th><th>{t('Status')}</th><th>{t('Order date')}</th><th>{t('Due date')}</th>
            <th className="num">{t('Value')}</th>
          </tr></thead>
          <tbody>{orders.map((order) => <tr key={order.salesOrderId} data-row={order.salesOrderId} className={order.status === 'cancelled' ? 'is-off' : undefined}>
            <td className="ui-nowrap-text"><button type="button" data-tone="link" aria-label={t('Open {number}', { number: order.orderNumber })}
              onClick={() => choose(order)}>{order.orderNumber}</button></td>
            <td>{order.partnerName}</td>
            <td><StatusMark tone={statusTone(order.status)}>{statusText(order.status)}{(order.status === 'confirmed' || order.status === 'closed') && order.shipping !== 'none'
              ? ` · ${order.shipping === 'full' ? t('shipped') : t('partly shipped')}` : ''}</StatusMark></td>
            <td className="ui-nowrap-text">{order.orderDate}</td>
            <td className="ui-nowrap-text"><DueCell order={order} /></td>
            <td className="num">{formatQty(order.orderValue)}</td>
          </tr>)}</tbody>
        </table>}
        <MoreRows query={query} shown={orders.length} />
        <PriceListPanel projectId={projectId} customers={customers} partners={partnersQuery.data ?? []} items={items} itemIds={itemIds} />
        <PriceChangePanel projectId={projectId} partners={partnersQuery.data ?? []} items={allItems ?? []} />
        <CustomerCodesPanel projectId={projectId} customers={customers} partners={partnersQuery.data ?? []} items={items} itemIds={itemIds} />
      </section>

      <div ref={formRef} className="ui-field--shrink">
      <form onSubmit={submit} aria-label={open ? open.orderNumber : t('New quote')} className="ui-stack ui-page--start">
        <h2 className="ui-flush">{open ? `${open.orderNumber} · ${statusText(open.status)}` : t('New quote')}</h2>
        {open && <button type="button" data-stacked-only onClick={() => showRow(listRef.current, open.salesOrderId)}>
          {t('Back to the list')}</button>}
        {open?.status === 'cancelled' && <p className="inspector-hint">{t('Cancelled: {reason}', { reason: open.cancelReason ?? '' })}</p>}
        {open?.status === 'closed' && <p className="inspector-hint">{t('Closed: {reason}', { reason: open.closeReason ?? '' })}</p>}
        {again && <div role="status" className="inspector-hint">
          <p className="ui-flush">{t('From {number}. The due date and the customer order number are left for you to fill.', { number: again.orderNumber })}</p>
          {!form.partnerId && <p className="ui-flush">{t('{customer} is no longer an active customer. Choose another one.', { customer: again.partnerName })}</p>}
          {form.lines.some((line) => gone.has(line.itemId)) && <p className="ui-flush">
            {t('Some items can no longer be sold. They are marked below.')}</p>}
        </div>}
        {open && open.status !== 'cancelled' && <Link to={`/projects/${encodeURIComponent(projectId)}/sales/orders/${encodeURIComponent(open.salesOrderId)}/quote`}
          title={dirty ? t('The print shows the quote as last saved.') : undefined}>
          {open.status === 'quote' ? t('Print quote') : t('Print order confirmation')}</Link>}
        <fieldset disabled={!editable || busy} className="ui-bare-group ui-bare-group--spaced">
          <label>{t('Customer')}<select value={form.partnerId} onChange={(event) => change({ ...form, partnerId: event.target.value })}>
            <option value="">{t('Choose a customer')}</option>
            {open && !customers.some((one) => one.partnerId === open.partnerId) &&
              <option value={open.partnerId}>{open.partnerName}</option>}
            {customers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
          </select></label>
          <label>{t('Customer order number')}<input value={form.customerReference} maxLength={50}
            onChange={(event) => change({ ...form, customerReference: event.target.value })} /></label>
          <div className="ui-flex-row">
            <label>{t('Order date')}<input type="date" value={form.orderDate} onChange={(event) => change({ ...form, orderDate: event.target.value })} /></label>
            <label>{t('Due date')}<input type="date" value={form.dueDate} onChange={(event) => change({ ...form, dueDate: event.target.value })} /></label>
          </div>
          <label className="ui-cluster"><input type="checkbox" checked={ownDates} onChange={(event) => {
            setByLine(event.target.checked)
            if (!event.target.checked && ownDates) change({ ...form, lines: form.lines.map((line) => ({ ...line, dueDate: undefined })) })
          }} />{t('Lines are due on different days')}</label>
          <div ref={keys.box} onKeyDown={keys.onKeyDown} className="ui-scroll-x"><table aria-label={t('Lines')} className="sales-lines" role="table" data-width="full" data-align="left">
            {/* Laid out as a grid (sales.css): the roles keep it a table to a screen reader. */}
            <thead role="rowgroup"><tr role="row"><th role="columnheader">{t('Item')}</th><th role="columnheader">{t('Quantity')}</th>
              <th role="columnheader">{t('Unit price')}</th><th role="columnheader">{t('Value')}</th><th role="columnheader"><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
            <tbody role="rowgroup">{form.lines.map((line, at) => <tr role="row" key={at}>
              <td role="cell"><select data-line={at} data-cell="item" aria-label={t('Line {n} item', { n: at + 1 })} value={line.itemId} data-width="item"
                onChange={(event) => changeLine(at, { itemId: event.target.value })}>
                <option value="">{t('Choose an item')}</option>
                {open?.lines.filter((saved) => saved.itemId === line.itemId && !items.some((item) => item.itemId === saved.itemId))
                  .slice(0, 1).map((saved) => <option key={saved.itemId} value={saved.itemId}>{saved.itemCode}</option>)}
                {!open && dealShown?.lines.filter((saved) => saved.itemId === line.itemId && !items.some((item) => item.itemId === saved.itemId))
                  .slice(0, 1).map((saved) => <option key={saved.itemId} value={saved.itemId}>{saved.itemCode ?? t('Unavailable item')}</option>)}
                {gone.has(line.itemId) && <option value={line.itemId}>{gone.get(line.itemId)?.itemCode} · {gone.get(line.itemId)?.itemName}</option>}
                {items.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
              </select>
                {gone.has(line.itemId) && <div className="inspector-hint"><strong>{gone.get(line.itemId)?.how === 'deleted'
                  ? t('This item was deleted.') : t('This item is no longer sold.')}</strong></div>}
                <CustomerCodeNote text={customerItemText((editable ? customerCodes : open?.lines ?? []).find((one) => one.itemId === line.itemId) ?? {})} />
                {ownDates && <input type="date" data-line={at} data-cell="due" aria-label={t('Line {n} due date', { n: at + 1 })} value={line.dueDate ?? ''}
                  onChange={(event) => changeLine(at, { dueDate: event.target.value || undefined })} />}</td>
              <td role="cell"><input data-line={at} data-cell="quantity" aria-label={t('Line {n} quantity', { n: at + 1 })} inputMode="decimal" value={line.quantity} data-width="tiny"
                onChange={(event) => changeLine(at, { quantity: event.target.value })} /></td>
              <td role="cell"><input data-line={at} data-cell="price" aria-label={t('Line {n} unit price', { n: at + 1 })} inputMode="decimal" value={line.unitPrice} data-width="compact"
                onChange={(event) => changeLine(at, { unitPrice: event.target.value, listed: false })} />
                <ListedNote line={line} found={editable && line.itemId ? listedFor(prices, tiers, line.itemId, line.quantity, form.orderDate) : null} />
                {editable && <PastPrices line={at + 1} prices={pastPricesOf(pastPrices, line.itemId)}
                  onUse={(unitPrice) => changeLine(at, { unitPrice: String(unitPrice), listed: false })} />}</td>
              <td role="cell">{lineValue(line) === null ? '—' : formatQty(lineValue(line))}</td>
              <td role="cell">{form.lines.length > 1 && <button type="button" aria-label={t('Remove line {n}', { n: at + 1 })}
                onClick={() => {
                  change({ ...form, lines: form.lines.filter((_, i) => i !== at) })
                  keys.focusLine(Math.min(at, form.lines.length - 2))
                }}>×</button>}</td>
            </tr>)}</tbody>
          </table></div>
          <button type="button" onClick={() => { addLine(form.lines.length); keys.focusLine(form.lines.length) }}>{t('Add line')}</button>
          {editable && <p className="inspector-hint ui-flush">{t(LINE_KEYS)}</p>}
          {editable && <PasteLines key={open?.salesOrderId ?? 'new'} room={MOST_LINES - withPasted(form.lines, []).length}
            context={{ items: (allItems ?? []).map((item) => ({ ...item, active: isSold(item) })), customerCodes, from: form.orderDate, notBefore: true, taken: null }}
            blankPrice={t('A blank price follows the customer\'s price list.')}
            codesHint={form.partnerId ? undefined : t('Choose the customer first to find items by its own codes.')}
            onLines={(pasted, left) => {
              const kept = withPasted(form.lines, []).length
              change({ ...form, lines: withPasted(form.lines, pasted) })
              if (left === 0) keys.focusLine(kept, 'quantity')
            }} />}
          {editable && <CustomerCodeEntry codes={customerCodes} sold={items}
            onItem={(itemId) => change({ ...form, lines: withItem(form.lines, itemId) })} />}
          <p aria-label={t('Total')} className="ui-flush">{t('Total')}: {formatQty(formTotal(form))}</p>
          {editable && <ShipDatesPanel projectId={projectId} lines={form.lines} onDueDate={(dueDate) => change({ ...form, dueDate })} />}
          <label>{t('Note')}<input value={form.note} maxLength={500} onChange={(event) => change({ ...form, note: event.target.value })} /></label>
          {editable && <button type="submit">{open ? t('Save quote') : t('Add quote')}</button>}
        </fieldset>
        {shownError && <p role="alert">{shownError}</p>}
        {open?.status === 'quote' && <button type="button" disabled={busy || dirty}
          title={dirty ? t('Save the quote before confirming it.') : undefined}
          onClick={() => confirm.mutate({ salesOrderId: open.salesOrderId, expectedVersion: open.version }, {
            onSuccess: start,
            onError: (failure) => {
              if (errorStatus(failure) !== 409) return
              fetchCreditCheck(open.salesOrderId).then((check) => setCredit(check.over ? check : null)).catch(() => setCredit(null))
            },
          })}>
          {t('Confirm order')}</button>}
        {open?.status === 'quote' && credit?.salesOrderId === open.salesOrderId && <div role="group" aria-label={t('Credit limit')}
          className="inspector-hint ui-stack--snug">
          <p className="ui-flush">{t('{customer} would owe {total} won, over its credit limit of {limit} won.', {
            customer: open.partnerName, total: won(credit.total), limit: won(credit.creditLimit ?? 0) })}</p>
          <p className="ui-flush">{t('Owed and shipped {owed} · still to ship {open} · this order {mine}', {
            owed: won(credit.owed), open: won(credit.openOrders), mine: won(credit.thisOrder) })}</p>
          <div className="ui-reason">
            <label>{t('Reason to go over the limit')}<input value={creditReason} maxLength={500}
              onChange={(event) => setCreditReason(event.target.value)} /></label>
            <button type="button" disabled={busy || dirty || !creditReason.trim()}
              onClick={() => confirm.mutate({ salesOrderId: open.salesOrderId, expectedVersion: open.version, overCreditLimit: true,
                reason: creditReason.trim() }, { onSuccess: start })}>{t('Confirm over the limit')}</button>
          </div>
        </div>}
        {open?.creditOverrideReason && <p className="inspector-hint">{t('Confirmed over the credit limit: {reason}',
          { reason: open.creditOverrideReason })}</p>}
        {cancelledWith.length > 0 && <p role="status" className="ui-flush">
          {t('Cancelled with the order: {numbers}', { numbers: cancelledWith.join(', ') })}</p>}
        {asksWorkOrders && openWorkOrders.isError && <p role="alert">
          {errorMessage(openWorkOrders.error, t('Could not load the open work orders.'))}</p>}
        {asksWorkOrders && (openWorkOrders.data ?? []).length > 0 && <OpenWorkOrdersChoice workOrders={openWorkOrders.data ?? []}
          chosen={chosen} disabled={busy} onChange={setChosen} />}
        {open?.status === 'confirmed' && <div className="ui-reason">
          <label>{t('Reason to close')}<input value={closeReason} maxLength={500}
            onChange={(event) => setCloseReason(event.target.value)} /></label>
          <button type="button" disabled={busy || !closeReason.trim()}
            title={t('Gives up what is left to ship; the order can be reopened.')}
            onClick={() => end(close, closeReason)}>{t('Close order')}</button>
        </div>}
        {open?.status === 'closed' && <button type="button" disabled={busy}
          onClick={() => reopen.mutate({ salesOrderId: open.salesOrderId, expectedVersion: open.version }, { onSuccess: start })}>
          {t('Reopen order')}</button>}
        {open && open.status !== 'cancelled' && <div className="ui-reason">
          <label>{t('Reason to cancel')}<input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
          <button type="button" disabled={busy || !reason.trim()}
            onClick={() => end(cancel, reason)}>
            {t('Cancel order')}</button>
        </div>}
        {open && <button type="button" disabled={busy} title={t('Starts a new quote with the same customer, items and quantities.')}
          onClick={() => orderAgain(open)}>{t('Order again')}</button>}
        {open && <button type="button" onClick={() => start(null)}>{t('New quote')}</button>}
      </form>
      {(open?.status === 'confirmed' || open?.status === 'closed') && (open.status === 'confirmed' || (open.dateChanges ?? []).length > 0) &&
        <DueDatesPanel key={`due-${open.salesOrderId}`} projectId={projectId} order={current ?? open} onMoved={start} />}
      {open?.status === 'confirmed' && editionAllows(edition.data, 'mes') && <OrderPlanPanel projectId={projectId} order={current ?? open} />}
      {open && open.status !== 'quote' && <OrderPurchasePanel key={`buy-${open.salesOrderId}`} projectId={projectId}
        salesOrderId={open.salesOrderId} suppliers={partners.filter((one) => one.supplier)} />}
      {open?.status === 'confirmed' && <ReservePanel key={`hold-${open.salesOrderId}`} projectId={projectId}
        order={current ?? open} />}
      {open?.status === 'confirmed' && <ShipPanel key={open.salesOrderId} projectId={projectId} order={open} />}
      {(open?.status === 'confirmed' || open?.status === 'closed') && <ReturnPanel key={`return-${open.salesOrderId}`}
        projectId={projectId} order={open} />}
      </div>
    </div>
  </div>
}

/** The next day something of the order is due, and that its lines are due on more than one. */
function DueCell({ order }: { order: SalesOrderDto }) {
  const { date, days } = nextDue(order)
  return <>{date ?? '—'}{days > 1 && <div className="inspector-hint">{t('{count} due dates', { count: days })}</div>}</>
}

/** What the customer calls the line's item, when a code is kept (ADR-119). */
function CustomerCodeNote({ text }: { text: string | null }) {
  return text ? <div className="inspector-hint">{t("Customer's code: {code}", { code: text })}</div> : null
}

/** Which price of the customer's list holds for the line, and whether the line has it. */
function ListedNote({ line, found }: { line: SalesLineForm; found: Listed | null }) {
  if (!found) return null
  const price = formatQty(found.unitPrice)
  const from = found.tier && t('from {quantity}, {first} to {last}',
    { quantity: formatQty(found.tier.minQuantity), first: found.tier.validFrom, last: found.tier.validTo ?? t('no end') })
  const taken = Number(line.unitPrice) === found.unitPrice && line.unitPrice.trim() !== ''
  return <div className="inspector-hint">{taken ? t('List price') : t('List says {price}', { price })}{from ? ` · ${from}` : ''}</div>
}
