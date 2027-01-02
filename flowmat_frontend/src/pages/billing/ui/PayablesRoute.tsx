import { useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { TaxType } from '../../../entities/billing/api/useBilling'
import {
  usePayablesQuery,
  usePurchaseCandidatesQuery,
  useOpenPurchaseInvoicesQuery,
  usePurchaseInvoicePagesQuery,
  usePurchaseMutations,
  useSupplierPaymentPages,
  type SupplierPaymentMethod,
} from '../../../entities/billing/api/usePurchases'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { taxTypeText, won } from '../model/billingModel'
import { SUPPLIER_PAYMENT_METHODS, supplierPaymentInput } from '../model/paymentModel'
import { purchasePayload, purchaseTotals, type PurchaseForm } from '../model/purchaseModel'
import { BankWithdrawalPanel } from './BankWithdrawalPanel'
import { OffsetForm } from './OffsetForm'
import { PurchaseCreditPanel } from './PurchaseCreditPanel'
import { SupplierRefundPanel } from './SupplierRefundPanel'
import { AgingTable, newRequestId, PaymentTable, RecordPaymentForm, usePaymentFinding } from './PaymentParts'
import './billing.css'
import { UnbilledReceipts } from './UnbilledReceipts'
import { useEntryForm } from './useEntryForm'
import { PageHeader } from '../../../shared/ui/PageHeader'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { EmptyState, LoadingState } from '../../../shared/ui/States'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { ClosedCancelNote, ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { inClosedMonth } from '../model/periodCloseModel'

/**
 * What is owed to suppliers (docs/architecture/adr/ADR-058-purchase-invoices.md): their invoices recorded from receipts at the order
 * prices, payments put on the invoices that fall due first, offsets for return credits, and the balance by days past due.
 */
export function PayablesRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [asOf, setAsOf] = useState(() => localToday(new Date()))
  const owed = usePayablesQuery(projectId, asOf)
  const suppliers = (usePartnersQuery(projectId).data ?? []).filter((one) => one.supplier)
  const invoices = useOpenPurchaseInvoicesQuery(projectId)
  const finding = usePaymentFinding()
  const payments = useSupplierPaymentPages(projectId, finding.filter)
  const mutations = usePurchaseMutations(projectId)
  const { pay, apply, cancelPayment, release } = mutations
  const form = useEntryForm(t('Record an invoice or payment'))
  return <div className="billing-route app-page">
    <div className="ui-flex-row">
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing`} className="ui-back-link">{t('Back to invoices')}</Link>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/ledger?side=payable`} className="ui-back-link">{t('Partner ledger')}</Link>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/opening-balances?side=payable`} className="ui-back-link">{t('Opening balances')}</Link>
    </div>
    <PageHeader title={t('Payables')}>{form.button}</PageHeader>
    <p className="inspector-hint">{t('Record each supplier invoice from what was received, at the order prices, then what was paid. The balance shows how long each is past due.')}</p>
    <div className="billing-layout">
      <div className="ui-column ui-field--shrink">
        <AgingTable title={t('What is owed to suppliers')} tableLabel={t('Payables')} partyLabel={t('Supplier')} invoicedLabel={t('Purchased')} settledLabel={t('Paid')}
          emptyText={t('Nothing is owed to suppliers.')} rows={owed.data?.map((row) => ({ ...row, settled: row.paid }))}
          isPending={owed.isPending} error={owed.error} asOf={asOf} onAsOf={setAsOf} />
        <UnbilledReceipts projectId={projectId} />
        <PurchaseInvoiceList projectId={projectId} />
        <PaymentTable side="paid" partyLabel={t('Supplier')} dateLabel={t('Paid on')} isPending={payments.isPending} error={payments.error}
          rows={payments.data?.pages.flatMap((page) => page.items).map((one) => ({ ...one, date: one.paidOn }))}
          finding={finding} more={payments} applying={apply.isPending}
          cancelling={cancelPayment.isPending} failure={apply.error ?? cancelPayment.error ?? release.error} releasing={release.isPending}
          onRelease={(input, done) => release.mutate(input, { onSuccess: done })}
          onApply={(paymentId, requestId, done) => apply.mutate({ paymentId, requestId }, { onSettled: done })}
          onCancel={(paymentId, reason) => cancelPayment.mutate({ paymentId, reason })} />
        <SupplierRefundPanel projectId={projectId} />
        <BankWithdrawalPanel projectId={projectId} suppliers={suppliers} invoices={invoices.data ?? []} />
      </div>
      <div ref={form.entry} className="ui-column billing-entry" data-open={form.open || undefined}>
        <NewPurchaseInvoice projectId={projectId} suppliers={suppliers} />
        <RecordPaymentForm<SupplierPaymentMethod> side="paid" formLabel={t('Record a payment to a supplier')} partyLabel={t('Supplier')}
          choosePartyText={t('Choose a supplier')} parties={suppliers} invoices={invoices.data ?? []} methods={SUPPLIER_PAYMENT_METHODS}
          defaultMethod="bank_transfer" dateLabel={t('Paid on')} referenceLabel={t('Payee or memo')}
          noOpenText={t('Nothing recorded from this supplier is left to pay; the money stays on no invoice until one is recorded.')}
          pending={pay.isPending} error={pay.error} recordedNumber={pay.data?.paymentNumber ?? null}
          onRecord={(draft, done) => pay.mutate(supplierPaymentInput(draft), { onSuccess: done })} />
        <OffsetForm projectId={projectId} suppliers={suppliers} pending={pay.isPending} error={pay.variables?.method === 'offset' ? pay.error : null}
          recorded={pay.data ?? null} onRecord={(input, done) => pay.mutate(input, { onSuccess: done })} />
      </div>
    </div>
  </div>
}

function NewPurchaseInvoice({ projectId, suppliers }: { projectId: string; suppliers: { partnerId: string; partnerName: string }[] }) {
  const [form, setForm] = useState<PurchaseForm>(() => ({ partnerId: '', receiptIds: [], issueDate: localToday(new Date()),
    taxType: 'taxable', supplierInvoiceNumber: '', supplierTotal: '', note: '' }))
  const [problem, setProblem] = useState<string | null>(null)
  const candidates = usePurchaseCandidatesQuery(projectId, form.partnerId)
  const { record } = usePurchaseMutations(projectId)
  const requestId = useRef(newRequestId('purchase'))
  const closed = useClosedThrough()
  const rows = candidates.data ?? []
  const totals = purchaseTotals(rows, form.receiptIds, form.taxType)
  const shown = problem ?? (record.isError ? errorMessage(record.error) : null)
  return <form aria-label={t('Record a supplier invoice')} className="ui-stack--snug" onSubmit={(event) => {
    event.preventDefault()
    const payload = purchasePayload(form, rows, requestId.current)
    setProblem(payload.error)
    if (payload.input) {
      record.mutate(payload.input, { onSuccess: () => {
        requestId.current = newRequestId('purchase')
        setForm({ ...form, receiptIds: [], supplierInvoiceNumber: '', supplierTotal: '', note: '' })
      } })
    }
  }}>
    <h2 className="ui-flush">{t('Record a supplier invoice')}</h2>
    <label>{t('Supplier')}<select value={form.partnerId} onChange={(event) => setForm({ ...form, partnerId: event.target.value, receiptIds: [] })}>
      <option value="">{t('Choose a supplier')}</option>
      {suppliers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    {form.partnerId && candidates.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('Everything received from this supplier is on an invoice.')}</p>}
    {rows.length > 0 && <fieldset aria-label={t('Receipts to invoice')} className="ui-stack--close">
      <legend>{t('Receipts to invoice')}</legend>
      {rows.map((one) => <label key={one.receiptId} className="ui-choice">
        <input type="checkbox" disabled={one.supplyAmount == null} checked={form.receiptIds.includes(one.receiptId)}
          onChange={(event) => setForm({ ...form, receiptIds: event.target.checked ? [...form.receiptIds, one.receiptId]
            : form.receiptIds.filter((id) => id !== one.receiptId) })} />
        <span>{one.orderNumber} · {one.itemCode} · {one.quantity} {one.unitCode ?? ''} · {one.receivedOn} · {one.supplyAmount == null
          ? t('no price on the order') : won(one.supplyAmount)}{one.returnedOnLine > 0
          ? ` · ${t('{quantity} returned on this line', { quantity: `${one.returnedOnLine} ${one.unitCode ?? ''}`.trim() })}` : ''}{
          one.closedReason ? ` · ${t('closed: {reason}', { reason: one.closedReason })}` : ''}</span>
      </label>)}
    </fieldset>}
    <div className="ui-flex-row">
      <label>{t('Issue date')}<input type="date" value={form.issueDate} onChange={(event) => setForm({ ...form, issueDate: event.target.value })} /></label>
      <label>{t('Tax')}<select value={form.taxType} onChange={(event) => setForm({ ...form, taxType: event.target.value as TaxType })}>
        {(['taxable', 'zero_rated', 'exempt'] as TaxType[]).map((type) => <option key={type} value={type}>{taxTypeText(type)}</option>)}
      </select></label>
    </div>
    <ClosedDateNote closedThrough={closed} date={form.issueDate} />
    <div className="ui-flex-row">
      <label>{t("Supplier's invoice number")}<input value={form.supplierInvoiceNumber} maxLength={50}
        onChange={(event) => setForm({ ...form, supplierInvoiceNumber: event.target.value })} /></label>
      <label>{t("Supplier's total")}<input inputMode="numeric" value={form.supplierTotal} maxLength={22}
        onChange={(event) => setForm({ ...form, supplierTotal: event.target.value })} /></label>
    </div>
    <p aria-label={t('Invoice amounts')} className="ui-flush">
      {t('Supply {supply} · Tax {tax} · Total {total}', { supply: won(totals.supply), tax: won(totals.tax), total: won(totals.total) })}</p>
    {shown && <p role="alert">{shown}</p>}
    {record.isSuccess && <p role="status">{t('{number} recorded.', { number: record.data.invoiceNumber })}</p>}
    <button type="submit" disabled={record.isPending}>{t('Record supplier invoice')}</button>
  </form>
}

function PurchaseInvoiceList({ projectId }: { projectId: string }) {
  // Opened from the day's work with one invoice to find (ADR-111).
  const search = useSearchText(useSearchParams()[0].get('q') ?? '')
  const query = usePurchaseInvoicePagesQuery(projectId, search.text ? { q: search.text } : {})
  const { cancelInvoice } = usePurchaseMutations(projectId)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const invoices = query.data?.pages.flatMap((page) => page.items) ?? []
  const closed = useClosedThrough()
  const [creditingId, setCreditingId] = useState<string | null>(null)
  const credited = invoices.find((one) => one.invoiceId === creditingId) ?? null
  return <section aria-label={t('Supplier invoices')} className="ui-scroller">
    <h2 className="ui-flush">{t('Supplier invoices')}</h2>
    <SearchBox label={t('Search supplier invoices')} placeholder={t('number, supplier, order or item')} search={search} />
    {query.isPending && <LoadingState message={t('Loading supplier invoices...')} />}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && invoices.length === 0 && <EmptyState message={search.text ? t('No supplier invoices match.') : t('No supplier invoices yet.')} />}
    {invoices.length > 0 && <table aria-label={t('Supplier invoice list')} className="billing-documents" data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Supplier')}</th><th>{t("Supplier's number")}</th><th>{t('Issue date')}</th>
        <th>{t('Payment due')}</th><th className="num">{t('Total')}</th><th className="num">{t('Paid')}</th><th className="num">{t('Balance')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{invoices.map((one) => <tr key={one.invoiceId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td className="ui-nowrap-text">{one.invoiceNumber}{one.opening && <div className="inspector-hint">{t('Opening balance')}</div>}</td><td>{one.partnerName}</td><td className="ui-nowrap-text">{one.supplierInvoiceNumber ?? '—'}</td><td className="ui-nowrap-text">{one.issueDate}</td>
        <td className="ui-nowrap-text">{one.dueDate}</td><td className="num">{won(one.totalAmount)}{(one.creditedAmount ?? 0) > 0 &&
          <div className="inspector-hint">{t('credit notes {amount}', { amount: `−${won(one.creditedAmount!)}` })}</div>}</td><td className="num">{won(one.paidAmount)}</td><td className="num">{won(one.balance)}</td>
        <td><StatusMark tone={one.status === 'cancelled' ? 'off' : one.balance === 0 ? 'good' : 'doing'}>{one.status === 'cancelled' ? t('Cancelled') : one.balance === 0 ? t('Paid in full') : t('Recorded')}</StatusMark></td>
        <td className="ui-cluster">{one.status === 'recorded' && <>
          {!one.opening && <button type="button" aria-label={t('Supplier credit note for {number}', { number: one.invoiceNumber })}
            onClick={() => setCreditingId(one.invoiceId)}>{t('Supplier credit note')}</button>}
          {inClosedMonth(closed, one.issueDate) ? <ClosedCancelNote closedThrough={closed!} /> : <>
            <input aria-label={t('Reason to cancel {number}', { number: one.invoiceNumber })} value={reasons[one.invoiceId] ?? ''}
              maxLength={500} data-width="reason" placeholder={t('Reason to cancel')}
              onChange={(event) => setReasons({ ...reasons, [one.invoiceId]: event.target.value })} />
            <button type="button" disabled={cancelInvoice.isPending || !(reasons[one.invoiceId] ?? '').trim()}
              onClick={() => cancelInvoice.mutate({ invoiceId: one.invoiceId, reason: (reasons[one.invoiceId] ?? '').trim() })}>
              {t('Cancel invoice')}</button>
          </>}
        </>}</td>
      </tr>)}</tbody>
    </table>}
    <MoreRows query={query} shown={invoices.length} />
    {cancelInvoice.isError && <p role="alert">{errorMessage(cancelInvoice.error)}</p>}
    {credited && <PurchaseCreditPanel key={credited.invoiceId} projectId={projectId} invoice={credited} onClose={() => setCreditingId(null)} />}
  </section>
}
