import { useState, type FormEvent } from 'react'
import { fetchPartners } from '../../../entities/partner/api/usePartners'
import { ValueSheetPanel } from '../../sales/ui/ValueSheetPanel'
import { Link } from 'react-router-dom'
import { usePurchaseItemPricesQuery, useSupplierPurchaseSummaryQuery } from '../../../entities/purchasing/api/usePurchaseOrders'
import {
  useSetSupplierItemMutation,
  useSupplierItemsQuery,
  useSupplierMutations,
  useSuppliersQuery,
  type SupplierDto,
} from '../../../entities/purchasing/api/useSuppliers'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ItemDto } from '../../../shared/types/api'
import { pickableItems } from '../model/itemStatusModel'
import { typedPrice } from '../model/purchaseOrderModel'
import {
  EMPTY_SUPPLIER_FORM,
  leadTimeText,
  pricesInOrder,
  averageDaysLateText,
  supplierForm,
  summaryInOrder,
  supplierPayload,
  usualPriceText,
  type SupplierForm,
} from '../model/supplierModel'
import { t, nameOf } from '../../../shared/i18n/t'
import { EmptyState, LoadingState } from '../../../shared/ui/States'

/**
 * The suppliers a project buys from (docs/domain/purchasing.md PO18-PO21): the partners with the supplier role, whose name, contact
 * and state are the partner's (docs/architecture/adr/ADR-052-supplier-is-partner.md). Once one is listed, purchase orders name an active
 * supplier from the list; a supplier is switched off, never deleted, and orders keep the name they were given. Below, how each
 * supplier's orders arrived against their dates (PO24), what was spent with each (PO41), and which supplier each item usually
 * comes from (PO29-PO31).
 */
export function SuppliersPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const query = useSuppliersQuery(projectId)
  const { create, update } = useSupplierMutations(projectId)
  const [editing, setEditing] = useState<SupplierDto | null>(null)
  const [form, setForm] = useState<SupplierForm>(EMPTY_SUPPLIER_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const all = query.data ?? []
  // Delivery over a period by when orders came in (PO44); all time unless chosen.
  const [deliveryPeriod, setDeliveryPeriod] = useState(0)
  // Spend over a period (PO41); the section shows once anything was ordered at all.
  const [period, setPeriod] = useState(90)
  // Added up over every order on the server (docs/architecture/adr/ADR-103-list-paging.md).
  const summaryQuery = useSupplierPurchaseSummaryQuery(projectId, deliveryPeriod, period)
  const summary = summaryQuery.data && summaryInOrder(summaryQuery.data)
  const delivery = summary?.delivery ?? []
  const spend = summary?.spend ?? []
  const credits = summary?.credits ?? []
  const usual = useSupplierItemsQuery(projectId).data ?? []
  // One item's prices across suppliers and over time, from the orders placed (PO49).
  const priced = summary?.pricedItems ?? []
  const [priceItem, setPriceItem] = useState('')
  const pricesQuery = usePurchaseItemPricesQuery(projectId, priceItem)
  const prices = pricesInOrder(pricesQuery.data?.suppliers ?? [])
  const history = pricesQuery.data?.history ?? []
  const usualOf = usual.find((one) => one.itemId === priceItem)
  const setUsual = useSetSupplierItemMutation(projectId)
  const [usualForm, setUsualForm] = useState({ itemId: '', supplierId: '', supplierItemCode: '', unitPrice: '' })
  const [usualError, setUsualError] = useState<string | null>(null)
  const choices = pickableItems(items)
  const saveError = formError
    ?? (create.isError ? errorMessage(create.error) : null)
    ?? (update.isError ? errorMessage(update.error) : null)

  function start(one: SupplierDto | null) {
    setEditing(one)
    setForm(one ? supplierForm(one) : EMPTY_SUPPLIER_FORM)
    setFormError(null)
    create.reset()
    update.reset()
  }

  /** Picks an item and starts from its usual supplier, if it has one. */
  function pickItem(itemId: string) {
    const current = usual.find((one) => one.itemId === itemId)
    setUsualForm({ itemId, supplierId: current?.supplierId ?? '', supplierItemCode: current?.supplierItemCode ?? '',
      unitPrice: current?.unitPrice == null ? '' : String(current.unitPrice) })
    setUsualError(null)
    setUsual.reset()
  }

  function submitUsual(event: FormEvent) {
    event.preventDefault()
    if (!usualForm.itemId) return
    const current = usual.find((one) => one.itemId === usualForm.itemId)
    const unitPrice = typedPrice(usualForm.unitPrice)
    if (unitPrice === undefined) {
      setUsualError('Their price is 0 or more with at most four decimals, or empty. Use at most 10 digits before the decimal.')
      return
    }
    setUsualError(null)
    setUsual.mutate({ projectId, itemId: usualForm.itemId, supplierId: usualForm.supplierId || null,
      supplierItemCode: usualForm.supplierItemCode.trim() || null, unitPrice, expectedVersion: current?.version ?? null })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const payload = supplierPayload(form)
    setFormError(payload.error)
    if (!payload.input) return
    if (editing) {
      update.mutate({ supplierId: editing.supplierId, input: payload.input, active: form.active, expectedVersion: editing.version },
        { onSuccess: () => start(null) })
    } else create.mutate(payload.input, { onSuccess: () => start(null) })
  }

  return <section aria-label={t('Suppliers')} className="ui-split ui-split--side-320 ui-mt24">
    <div className="ui-scroll-x">
      <h2>{t('Suppliers')}</h2>
      <p className="inspector-hint">{t('Once a supplier is listed, purchase orders name an active one from this list. A lead time suggests when an order arrives.')}</p>
      {query.isPending && <LoadingState message={t('Loading suppliers...')} />}
      {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load the suppliers.'))}</p>}
      {query.isSuccess && all.length === 0 && <EmptyState message={t('No suppliers listed; purchase orders name any supplier.')} />}
      {all.length > 0 && <table aria-label={t('Supplier list')} data-width="full">
        <thead><tr><th>{t('Name')}</th><th>{t('Contact')}</th><th>{t('Lead time')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
        <tbody>{all.map((one) => <tr key={one.supplierId}>
          <td>{one.supplierName}</td>
          <td>{one.contact ?? '—'}</td>
          <td>{leadTimeText(one.leadTimeDays) || '—'}</td>
          <td>{nameOf('itemStatus', one.active ? 'active' : 'inactive')}</td>
          <td><button type="button" aria-label={t('Edit {supplierName}', { supplierName: one.supplierName })} onClick={() => start(one)}>{t('Edit')}</button></td>
        </tr>)}</tbody>
      </table>}
      {summaryQuery.isError && <p role="alert">{errorMessage(summaryQuery.error, t('Could not add up the suppliers\' orders.'))}</p>}
      {summary?.anyDelivery && <>
        <h3>{t('Delivery')}</h3>
        <label className="ui-caption">{t('Period')}{' '}
          <select aria-label={t('Delivery period')} value={deliveryPeriod} onChange={(event) => setDeliveryPeriod(Number(event.target.value))}>
            {[0, 30, 90, 365].map((days) => <option key={days} value={days}>{days ? t('last {count} days', { count: days }) : t('all time')}</option>)}
          </select>
        </label>
        <table aria-label={t('Supplier delivery')} data-width="full">
          <thead><tr><th>{t('Supplier')}</th><th className="num">{nameOf('supplierColumn', 'Received')}</th><th className="num">{t('On time (first date)')}</th><th className="num">{t('On time (last date)')}</th><th className="num">{t('Lines on time')}</th>
            <th className="num">{t('Avg days late')}</th><th className="num">{t('Late now')}</th></tr></thead>
          <tbody>{delivery.map((one) => <tr key={one.supplierName}>
            <td>{one.supplierName}</td>
            <td className="num">{one.received}</td>
            <td className="num">{one.received ? t('{onTimeFirst} of {received}', { onTimeFirst: one.onTimeFirst, received: one.received }) : '—'}</td>
            <td className="num">{one.received ? t('{onTimeLast} of {received}', { onTimeLast: one.onTimeLast, received: one.received }) : '—'}</td>
            <td className="num">{one.linesReceived ? t('{linesOnTime} of {linesReceived}', { linesOnTime: one.linesOnTime, linesReceived: one.linesReceived }) : '—'}</td>
            <td className="num">{averageDaysLateText(one)}</td>
            <td className="num">{one.lateNow}</td>
          </tr>)}</tbody>
        </table>
        <p className="inspector-hint">{t('Fully received orders with an expected date, by the project day of their last receipt; the period counts those that came in within it. The first date is the order\'s own before any change. A line counts against its own date, or the order\'s; days late are averaged over orders in after the last date.')}</p>
      </>}

      {summary?.anySpend && <>
        <h3>{t('Spend')}</h3>
        <label className="ui-caption">{t('Period')}{' '}
          <select aria-label={t('Spend period')} value={period} onChange={(event) => setPeriod(Number(event.target.value))}>
            {[30, 90, 365, 0].map((days) => <option key={days} value={days}>{days ? t('last {count} days', { count: days }) : t('all time')}</option>)}
          </select>
        </label>
        {spend.length === 0 ? <p className="inspector-hint">{t('Nothing was ordered in this period.')}</p>
          : <table aria-label={t('Supplier spend')} data-width="full">
            <thead><tr><th>{t('Supplier')}</th><th className="num">{nameOf('supplierColumn', 'Orders')}</th><th className="num">{t('Ordered')}</th><th className="num">{nameOf('supplierColumn', 'Received')}</th><th className="num">{t('Returned')}</th><th className="num">{t('Lines without a price')}</th></tr></thead>
            <tbody>{spend.map((one) => <tr key={one.supplierName}>
              <td>{one.supplierName}</td>
              <td className="num">{one.orders}</td>
              <td className="num">{formatQty(one.ordered)}</td>
              <td className="num">{formatQty(one.received)}</td>
              <td className="num">{formatQty(one.returned)}</td>
              <td className="num">{one.unpriced}</td>
            </tr>)}</tbody>
          </table>}
        <p className="inspector-hint">{t('Orders ordered, received or closed in the period, at their agreed unit prices; lines without a price are only counted.')}</p>
      </>}

      {credits.length > 0 && <>
        <h3>{t('Credit due')}</h3>
        <table aria-label={t('Supplier credit due')} data-width="full">
          <thead><tr><th>{t('Supplier')}</th><th className="num">{t('Returns')}</th><th className="num">{nameOf('supplierColumn', 'Due')}</th><th className="num">{t('Returns without a price')}</th></tr></thead>
          <tbody>{credits.map((one) => <tr key={one.supplierName}>
            <td>{one.supplierName}</td>
            <td className="num">{one.returns}</td>
            <td className="num">{formatQty(one.due)}</td>
            <td className="num">{one.unpriced}</td>
          </tr>)}</tbody>
        </table>
        <p className="inspector-hint">{t('Returns not sent to be replaced, and replacements a closed order will not bring, until their credit is recorded on the order.')}</p>
      </>}

      {priced.length > 0 && <>
        <h3>{t('Item prices')}</h3>
        <label className="ui-caption">{t('Prices for')}{' '}
          <select aria-label={t('Prices for')} value={priceItem} onChange={(event) => setPriceItem(event.target.value)}>
            <option value="">{t('Choose an item')}</option>
            {priced.map((one) => <option key={one.itemId} value={one.itemId}>{one.itemCode}</option>)}
          </select>
        </label>
        {priceItem && <>
          {pricesQuery.isError && <p role="alert">{errorMessage(pricesQuery.error, t('Could not load the prices.'))}</p>}
          {pricesQuery.isPending && <LoadingState message={t('Loading prices...')} />}
          {pricesQuery.isSuccess && (prices.length === 0 ? <p className="inspector-hint">{t('No order placed for it has a price yet.')}</p>
            : <table aria-label={t('Item prices by supplier')} data-width="full">
              <thead><tr><th>{t('Supplier')}</th><th className="num">{t('Last price')}</th><th>{t('Last ordered')}</th><th className="num">{t('Lowest')}</th><th className="num">{nameOf('supplierColumn', 'Orders')}</th></tr></thead>
              <tbody>{prices.map((one) => <tr key={one.supplierName.toLowerCase()}>
                <td>{one.supplierName}{usualOf && usualOf.supplierName.trim().toLowerCase() === one.supplierName.toLowerCase() ? ' ' + t('(usual)') : ''}</td>
                <td className="num">{formatQty(one.lastPrice)}</td>
                <td>{one.lastDate} · {one.lastOrder}</td>
                <td className="num">{formatQty(one.lowestPrice)}</td>
                <td className="num">{one.orders}</td>
              </tr>)}</tbody>
            </table>)}
          {usualPriceText(usualOf) && <p className="inspector-hint">{usualPriceText(usualOf)}</p>}
          {history.length > 0 && <ul aria-label={t('Price history')} className="ui-list ui-tight ui-caption">
            {history.map((one) => <li key={one.orderNumber}>{`${one.date} · ${one.supplierName} · ${one.orderNumber} · ${formatQty(one.unitPrice)}`}</li>)}
          </ul>}
        </>}
        <p className="inspector-hint">{t('Unit prices agreed on orders placed (ordered, received or closed), newest first; the last ten are listed.')}</p>
      </>}

      <h3>{t('Usual suppliers')}</h3>
      <p className="inspector-hint">{t('Drafts from the reorder list and from work order needs go to each item\'s usual supplier, expected after its lead time.')}</p>
      <ValueSheetPanel projectId={projectId} sheet="supplier-items" title={t('Usual suppliers spreadsheet')} onExport={async () => {
        const partners = await fetchPartners(projectId)
        return usual.flatMap((one) => {
          // Of a deleted item there is nothing to find it by again.
          const item = items.find((each) => each.itemId === one.itemId)
          return item ? [{ itemCode: item.itemCode, itemName: item.itemName, partnerName: one.supplierName, supplierItemCode: one.supplierItemCode,
            unitPrice: one.unitPrice, partnerCode: partners.find((partner) => partner.partnerId === one.supplierId)?.partnerCode }] : []
        })
      }} />
      {usual.length > 0 && <table aria-label={t('Usual suppliers')} data-width="full">
        <thead><tr><th>{t('Item')}</th><th>{t('Supplier')}</th><th>{t('Their code')}</th><th>{t('Their price')}</th></tr></thead>
        <tbody>{usual.map((one) => <tr key={one.supplierItemId}>
          <td>{one.itemCode}</td>
          <td>{one.supplierName}{one.supplierActive ? '' : ' ' + t('(inactive)')}</td>
          <td>{one.supplierItemCode ?? '—'}</td>
          <td>{one.unitPrice == null ? '—' : formatQty(one.unitPrice)}</td>
        </tr>)}</tbody>
      </table>}
      <form aria-label={t('Usual supplier')} onSubmit={submitUsual} className="ui-entry-row ui-entry-row--fields ui-follow--snug">
        <label>{t('Item')}<select value={usualForm.itemId} onChange={(event) => pickItem(event.target.value)}>
          <option value="">{t('Choose an item')}</option>
          {choices.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
        </select></label>
        <label>{t('Usual supplier')}<select value={usualForm.supplierId} onChange={(event) => setUsualForm({ ...usualForm, supplierId: event.target.value })}>
          <option value="">{t('none')}</option>
          {all.filter((one) => one.active).map((one) => <option key={one.supplierId} value={one.supplierId}>{one.supplierName}</option>)}
        </select></label>
        <label>{t('Their code')}<input value={usualForm.supplierItemCode} maxLength={100}
          onChange={(event) => setUsualForm({ ...usualForm, supplierItemCode: event.target.value })} /></label>
        <label>{t('Their price')}<input type="number" min="0" step="any" value={usualForm.unitPrice} data-width="short"
          onChange={(event) => setUsualForm({ ...usualForm, unitPrice: event.target.value })} /></label>
        <button type="submit" disabled={!usualForm.itemId || setUsual.isPending}>{t('Save usual supplier')}</button>
      </form>
      {usualError && <p role="alert">{usualError}</p>}
      {setUsual.isError && <p role="alert">{errorMessage(setUsual.error, t('The usual supplier was not saved.'))}</p>}
      {setUsual.isSuccess && <p role="status" className="ui-caption">{t('Saved.')}</p>}
    </div>

    <form onSubmit={submit} aria-label={editing ? t('Edit supplier {supplierName}', { supplierName: editing.supplierName }) : t('New supplier')}
      className="ui-stack">
      <h3>{editing ? t('Edit {supplierName}', { supplierName: editing.supplierName }) : t('New supplier')}</h3>
      <label>{t('Name')}<input value={form.supplierName} maxLength={100} onChange={(event) => setForm({ ...form, supplierName: event.target.value })} /></label>
      <p className="inspector-hint" aria-label={t('Supplier contact')}>
        {editing ? t('Contact: {contact}. ', { contact: editing.contact ?? t('none') }) : t('A supplier is a partner; its contact details are kept there.') + ' '}
        <Link to={`/projects/${encodeURIComponent(projectId)}/partners`}>{t('Change contact details under Partners')}</Link>
      </p>
      <label>{t('Lead time (days)')}<input type="number" min="0" max="365" step="1" value={form.leadTimeDays}
        onChange={(event) => setForm({ ...form, leadTimeDays: event.target.value })} /></label>
      <label>{t('Note')}<input value={form.note} maxLength={500} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
      {editing && <label><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> {t('Active')}</label>}
      {saveError && <p role="alert">{saveError}</p>}
      <button type="submit" disabled={create.isPending || update.isPending}>{editing ? t('Save supplier') : t('Add supplier')}</button>
      {editing && <button type="button" onClick={() => start(null)}>{t('Stop editing')}</button>}
    </form>
  </section>
}
