import { useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  fetchTaxExport,
  useBillingProfileQuery,
  useInvoiceCandidatesQuery,
  useInvoiceMutations,
  useInvoicePagesQuery,
  useListedInvoiceQuery,
  useSaveBillingProfile,
  type TaxType,
} from '../../../entities/billing/api/useBilling'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import {
  invoiceTotals, profileForm, profilePayload, profileTypedOver, taxTypeText, won, type ProfileForm, type TypedProfile,
} from '../model/billingModel'
import { localToday } from '../../../shared/lib/localDate'
import { AccountingExport } from './AccountingExport'
import { CreditNotePanel } from './CreditNotePanel'
import { WriteOffPanel } from './WriteOffPanel'
import './billing.css'
import { useEntryForm } from './useEntryForm'
import { PageHeader } from '../../../shared/ui/PageHeader'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { RowMenu } from '../../../shared/ui/RowMenu'
import { EmptyState, LoadingState } from '../../../shared/ui/States'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { ClosedCancelNote, ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { MonthClosePanel } from './MonthClosePanel'
import { inClosedMonth } from '../model/periodCloseModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `invoice-${Date.now()}-${Math.random()}`
}

/**
 * Sales invoices (docs/architecture/adr/ADR-056-sales-invoices.md): the company's own business details, invoices made from a
 * customer's shipments in whole won, and the issued invoices of a period as CSV for tax invoices.
 */
export function BillingRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const form = useEntryForm(t('New invoice'))
  return <div className="billing-route app-page">
    <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
    <PageHeader title={t('Invoices')}>{form.button}</PageHeader>
    <div className="ui-flex-12">
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/month-end`}>{t('Month end in one go')}</Link>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/receivables`}>{t('Receivables and payments')}</Link>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/payables`}>{t('Supplier invoices and payments')}</Link>
    </div>
    <p className="inspector-hint">{t('Invoice what has shipped: supply amount and 10% tax in whole won. Tax invoices are issued from the export.')}</p>
    <div className="billing-layout">
      <div className="ui-column ui-field--shrink">
        <InvoiceList projectId={projectId} />
        <TaxExport projectId={projectId} />
        <AccountingExport projectId={projectId} />
        <MonthClosePanel projectId={projectId} />
      </div>
      <div className="ui-column billing-side">
        <div ref={form.entry} className="billing-entry" data-open={form.open || undefined}>
          <NewInvoice projectId={projectId} />
        </div>
        <CompanyDetails key={projectId} projectId={projectId} />
      </div>
    </div>
  </div>
}

function CompanyDetails({ projectId }: { projectId: string }) {
  const query = useBillingProfileQuery(projectId)
  const save = useSaveBillingProfile(projectId)
  // What was typed, if anything; until then the saved details. Nothing can be typed before they are here to be replaced.
  // They are saved from the version they were typed over, so what somebody else saved meanwhile is not written over unseen.
  const [typed, setTyped] = useState<TypedProfile | null>(null)
  const over = typed ? typed.over : query.data ?? null
  const form = typed?.form ?? profileForm(over)
  const [changed, setChanged] = useState<string[] | null>(null)
  const read = query.data !== undefined
  const [error, setError] = useState<string | null>(null)
  const fields: { field: keyof ProfileForm; label: string; max: number }[] = [
    { field: 'companyName', label: t('Company name'), max: 100 },
    { field: 'businessNumber', label: t('Business number'), max: 12 },
    { field: 'representative', label: t('Representative'), max: 50 },
    { field: 'address', label: t('Address'), max: 200 },
    { field: 'businessType', label: t('Business type'), max: 50 },
    { field: 'businessItem', label: t('Business item'), max: 50 },
    { field: 'email', label: t('E-mail'), max: 100 },
  ]
  async function readAgain() {
    setError(null)
    const newest = await query.refetch()
    if (newest.isError) return setError(errorMessage(newest.error))
    const merged = profileTypedOver({ over, form }, newest.data ?? null)
    setTyped(merged.typed)
    setChanged(merged.changed.map((one) => `${fields.find(({ field }) => field === one.field)?.label} ${one.from || '—'} → ${one.to || '—'}`))
    save.reset()
  }

  return <form aria-label={t('Company details')} className="ui-stack--snug" onSubmit={(event) => {
    event.preventDefault()
    const payload = profilePayload(form)
    setError(payload.error)
    setChanged(null)
    if (payload.input) save.mutate({ input: payload.input, expectedVersion: over?.version ?? null },
      // What was typed while it was being saved stays, over what is saved now.
      { onSuccess: (saved) => setTyped((now) => now === typed || !now ? null : { over: saved, form: now.form }) })
  }}>
    <h2 className="ui-flush">{t('Company details')}</h2>
    {query.isSuccess && !query.data && <p className="inspector-hint">{t('Enter your business details once; every invoice shows them.')}</p>}
    {!read && query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {fields.map(({ field, label, max }) => <label key={field}>{label}<input value={form[field]} maxLength={max} disabled={!read}
      onChange={(event) => setTyped({ over, form: { ...form, [field]: event.target.value } })} /></label>)}
    {(error ?? (save.isError ? errorMessage(save.error) : null)) && <p role="alert">{error ?? errorMessage(save.error)}</p>}
    {save.isError && errorStatus(save.error) === 409
      && <button type="button" data-align="start" onClick={() => void readAgain()}>{t('Read it again')}</button>}
    {changed && <p role="status">{changed.length === 0 ? t('Read again. What you typed is still here.')
      : t('Changed meanwhile: {codes}. What you typed is still here; check it and save again.', { codes: changed.join(', ') })}</p>}
    {save.isSuccess && !typed && <p role="status">{t('Saved.')}</p>}
    <button type="submit" disabled={!read || save.isPending}>{t('Save company details')}</button>
  </form>
}

function NewInvoice({ projectId }: { projectId: string }) {
  const customers = (usePartnersQuery(projectId).data ?? []).filter((one) => one.customer)
  const [partnerId, setPartnerId] = useState('')
  const candidates = useInvoiceCandidatesQuery(projectId, partnerId)
  const { issue } = useInvoiceMutations(projectId)
  const [chosen, setChosen] = useState<string[]>([])
  const [issueDate, setIssueDate] = useState(() => localToday(new Date()))
  const [taxType, setTaxType] = useState<TaxType>('taxable')
  const closed = useClosedThrough()
  const requestId = useRef(newRequestId())
  const rows = candidates.data ?? []
  const totals = invoiceTotals(rows.filter((one) => chosen.includes(one.shipmentId)).map((one) => one.supplyAmount), taxType)

  return <section aria-label={t('New invoice')} className="ui-stack--snug">
    <h2 className="ui-flush">{t('New invoice')}</h2>
    <label>{t('Customer')}<select value={partnerId} onChange={(event) => { setPartnerId(event.target.value); setChosen([]) }}>
      <option value="">{t('Choose a customer')}</option>
      {customers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    {partnerId && candidates.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('Nothing shipped to this customer is waiting for an invoice.')}</p>}
    {rows.length > 0 && <fieldset aria-label={t('Shipments to invoice')} className="ui-stack--close">
      <legend>{t('Shipments to invoice')}</legend>
      {rows.map((one) => <label key={one.shipmentId} className="ui-choice">
        <input type="checkbox" checked={chosen.includes(one.shipmentId)} onChange={(event) => setChosen(event.target.checked
          ? [...chosen, one.shipmentId] : chosen.filter((id) => id !== one.shipmentId))} />
        {one.shipmentNumber} · {one.orderNumber ?? '—'} · {one.shippedOn} · {won(one.supplyAmount)}
      </label>)}
    </fieldset>}
    <div className="ui-flex-row">
      <label>{t('Issue date')}<input type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} /></label>
      <label>{t('Tax')}<select value={taxType} onChange={(event) => setTaxType(event.target.value as TaxType)}>
        {(['taxable', 'zero_rated', 'exempt'] as TaxType[]).map((type) => <option key={type} value={type}>{taxTypeText(type)}</option>)}
      </select></label>
    </div>
    <ClosedDateNote closedThrough={closed} date={issueDate} />
    <p aria-label={t('Invoice amounts')} className="ui-flush">
      {t('Supply {supply} · Tax {tax} · Total {total}', { supply: won(totals.supply), tax: won(totals.tax), total: won(totals.total) })}</p>
    {issue.isError && <p role="alert">{errorMessage(issue.error)}</p>}
    {issue.isSuccess && <p role="status">{t('{number} issued.', { number: issue.data.invoiceNumber })}</p>}
    <button type="button" disabled={!partnerId || chosen.length === 0 || !issueDate || issue.isPending} onClick={() =>
      issue.mutate({ partnerId, shipmentIds: chosen, issueDate, taxType, note: null, requestId: requestId.current },
        { onSuccess: () => { requestId.current = newRequestId(); setChosen([]) } })}>{t('Issue invoice')}</button>
  </section>
}

function InvoiceList({ projectId }: { projectId: string }) {
  // Opened from the day's work with one invoice to find (ADR-111).
  const search = useSearchText(useSearchParams()[0].get('q') ?? '')
  const query = useInvoicePagesQuery(projectId, search.text ? { q: search.text } : {})
  const { cancel } = useInvoiceMutations(projectId)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [crediting, setCrediting] = useState<string | null>(null)
  const invoices = query.data?.pages.flatMap((page) => page.items) ?? []
  const row = (invoiceId: string | null) => invoices.find((one) => one.invoiceId === invoiceId)
  // Read by itself, so that its panel stays open whatever is searched for.
  const credited = useListedInvoiceQuery(projectId, crediting, row(crediting)).data ?? row(crediting) ?? null
  const [writingOff, setWritingOff] = useState<string | null>(null)
  const writtenOff = useListedInvoiceQuery(projectId, writingOff, row(writingOff)).data ?? row(writingOff) ?? null
  const closed = useClosedThrough()
  return <section aria-label={t('Invoice list')} className="ui-scroller ui-grid">
    <SearchBox label={t('Search invoices')} placeholder={t('number, customer, shipment or item')} search={search} />
    {query.isPending && <LoadingState message={t('Loading invoices...')} />}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && invoices.length === 0 && <EmptyState message={search.text ? t('No invoices match.') : t('No invoices yet.')} />}
    {invoices.length > 0 && <table aria-label={t('Invoices')} className="billing-documents" data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Customer')}</th><th>{t('Issue date')}</th><th>{t('Payment due')}</th><th className="num">{t('Supply')}</th>
        <th className="num">{t('Tax')}</th><th className="num">{t('Total')}</th><th className="num">{t('Received')}</th><th className="num">{t('Balance')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{invoices.map((one) => <tr key={one.invoiceId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td className="ui-nowrap-text">{one.invoiceNumber}{one.opening && <div className="inspector-hint">{t('Opening balance')}</div>}</td><td>{one.partnerName}</td><td className="ui-nowrap-text">{one.issueDate}</td><td className="ui-nowrap-text">{one.dueDate}</td>
        <td className="num">{won(one.supplyAmount)}</td><td className="num">{won(one.taxAmount)}</td><td className="num">{won(one.totalAmount)}</td>
        <td className="num">{won(one.paidAmount)}</td><td className="num">{won(one.balance)}</td>
        <td><StatusMark tone={one.status === 'cancelled' ? 'off' : one.balance === 0 ? 'good' : 'doing'}>{one.status === 'cancelled' ? t('Cancelled') : one.balance === 0 ? t('Paid in full') : t('Issued')}</StatusMark></td>
        <td className="ui-cluster">
          {!one.opening && <Link to={`/projects/${encodeURIComponent(projectId)}/billing/invoices/${encodeURIComponent(one.invoiceId)}`}>{t('Print')}</Link>}
          <RowMenu name={one.invoiceNumber} actions={[
            // An opening balance has no lines to credit (ADR-126).
            ...(one.opening ? [] : [{ label: t('Credit notes'), name: t('Credit note on {number}', { number: one.invoiceNumber }), onSelect: () => setCrediting(one.invoiceId) }]),
            { label: t('Write off'), name: t('Write off {number}', { number: one.invoiceNumber }), onSelect: () => setWritingOff(one.invoiceId) },
          ]} />
          {one.status === 'issued' && <>
            {inClosedMonth(closed, one.issueDate) ? <ClosedCancelNote closedThrough={closed!} /> : <>
              <input aria-label={t('Reason to cancel {number}', { number: one.invoiceNumber })} value={reasons[one.invoiceId] ?? ''}
                maxLength={500} data-width="reason" placeholder={t('Reason to cancel')}
                onChange={(event) => setReasons({ ...reasons, [one.invoiceId]: event.target.value })} />
              <button type="button" disabled={cancel.isPending || !(reasons[one.invoiceId] ?? '').trim()}
                onClick={() => cancel.mutate({ invoiceId: one.invoiceId, reason: (reasons[one.invoiceId] ?? '').trim() })}>
                {t('Cancel invoice')}</button>
            </>}
          </>}
        </td>
      </tr>)}</tbody>
    </table>}
    <MoreRows query={query} shown={invoices.length} />
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
    {credited && <CreditNotePanel key={credited.invoiceId} projectId={projectId} invoice={credited} onClose={() => setCrediting(null)} />}
    {writtenOff && <WriteOffPanel key={writtenOff.invoiceId} projectId={projectId} invoice={writtenOff} onClose={() => setWritingOff(null)} />}
  </section>
}

function TaxExport({ projectId }: { projectId: string }) {
  const today = localToday(new Date())
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function download() {
    setError(null)
    setBusy(true)
    try {
      const csv = await fetchTaxExport(projectId, from, to)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      link.download = `sales-invoices-${from}-${to}.csv`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }
  return <section aria-label={t('Tax invoice export')} className="ui-toolbar-end">
    <h2 className="ui-flush ui-full-row">{t('Tax invoice export')}</h2>
    <label>{t('From date')}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
    <label>{t('To date')}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    <button type="button" disabled={busy || !from || !to} onClick={() => void download()}>{t('Download CSV')}</button>
    {error && <p role="alert">{error}</p>}
  </section>
}
