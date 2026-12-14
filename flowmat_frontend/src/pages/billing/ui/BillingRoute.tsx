import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  fetchTaxExport,
  useBillingProfileQuery,
  useInvoiceCandidatesQuery,
  useInvoiceMutations,
  useInvoicesQuery,
  useSaveBillingProfile,
  type TaxType,
} from '../../../entities/billing/api/useBilling'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { invoiceTotals, profileForm, profilePayload, taxTypeText, won, type ProfileForm } from '../model/billingModel'
import { localToday } from '../../../shared/lib/localDate'
import { AccountingExport } from './AccountingExport'
import { CreditNotePanel } from './CreditNotePanel'
import { WriteOffPanel } from './WriteOffPanel'
import './billing.css'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `invoice-${Date.now()}-${Math.random()}`
}

/**
 * Sales invoices (docs/architecture/adr/ADR-056-sales-invoices.md): the company's own business details, invoices made from a
 * customer's shipments in whole won, and the issued invoices of a period as CSV for tax invoices.
 */
export function BillingRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  return <div className="billing-route app-page">
    <Link to="/" style={{ fontSize: 13, color: 'var(--accent)' }}>{t('Back to home')}</Link>
    <h1>{t('Invoices')}</h1>
    <div style={{ display: 'flex', gap: 12 }}>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/receivables`}>{t('Receivables and payments')}</Link>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/payables`}>{t('Supplier invoices and payments')}</Link>
    </div>
    <p className="inspector-hint">{t('Invoice what has shipped: supply amount and 10% tax in whole won. Tax invoices are issued from the export.')}</p>
    <div className="billing-layout">
      <div style={{ minWidth: 0, display: 'grid', gap: 16, alignContent: 'start' }}>
        <InvoiceList projectId={projectId} />
        <TaxExport projectId={projectId} />
        <AccountingExport projectId={projectId} />
      </div>
      <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
        <NewInvoice projectId={projectId} />
        <CompanyDetails projectId={projectId} />
      </div>
    </div>
  </div>
}

function CompanyDetails({ projectId }: { projectId: string }) {
  const query = useBillingProfileQuery(projectId)
  const save = useSaveBillingProfile(projectId)
  const [form, setForm] = useState<ProfileForm>(profileForm(null))
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (query.isSuccess) setForm(profileForm(query.data))
  }, [query.isSuccess, query.data])
  const fields: { field: keyof ProfileForm; label: string; max: number }[] = [
    { field: 'companyName', label: t('Company name'), max: 100 },
    { field: 'businessNumber', label: t('Business number'), max: 12 },
    { field: 'representative', label: t('Representative'), max: 50 },
    { field: 'address', label: t('Address'), max: 200 },
    { field: 'businessType', label: t('Business type'), max: 50 },
    { field: 'businessItem', label: t('Business item'), max: 50 },
    { field: 'email', label: t('E-mail'), max: 100 },
  ]
  return <form aria-label={t('Company details')} style={{ display: 'grid', gap: 6 }} onSubmit={(event) => {
    event.preventDefault()
    const payload = profilePayload(form)
    setError(payload.error)
    if (payload.input) save.mutate({ input: payload.input, expectedVersion: query.data?.version ?? null })
  }}>
    <h2 style={{ margin: 0 }}>{t('Company details')}</h2>
    {query.isSuccess && !query.data && <p className="inspector-hint">{t('Enter your business details once; every invoice shows them.')}</p>}
    {fields.map(({ field, label, max }) => <label key={field}>{label}<input value={form[field]} maxLength={max}
      onChange={(event) => setForm({ ...form, [field]: event.target.value })} /></label>)}
    {(error ?? (save.isError ? errorMessage(save.error) : null)) && <p role="alert">{error ?? errorMessage(save.error)}</p>}
    {save.isSuccess && <p role="status">{t('Saved.')}</p>}
    <button type="submit" disabled={save.isPending}>{t('Save company details')}</button>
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
  const requestId = useRef(newRequestId())
  const rows = candidates.data ?? []
  const totals = invoiceTotals(rows.filter((one) => chosen.includes(one.shipmentId)).map((one) => one.supplyAmount), taxType)

  return <section aria-label={t('New invoice')} style={{ display: 'grid', gap: 6 }}>
    <h2 style={{ margin: 0 }}>{t('New invoice')}</h2>
    <label>{t('Customer')}<select value={partnerId} onChange={(event) => { setPartnerId(event.target.value); setChosen([]) }}>
      <option value="">{t('Choose a customer')}</option>
      {customers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    {partnerId && candidates.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('Nothing shipped to this customer is waiting for an invoice.')}</p>}
    {rows.length > 0 && <fieldset aria-label={t('Shipments to invoice')} style={{ display: 'grid', gap: 2 }}>
      <legend>{t('Shipments to invoice')}</legend>
      {rows.map((one) => <label key={one.shipmentId} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input type="checkbox" checked={chosen.includes(one.shipmentId)} onChange={(event) => setChosen(event.target.checked
          ? [...chosen, one.shipmentId] : chosen.filter((id) => id !== one.shipmentId))} />
        {one.shipmentNumber} · {one.orderNumber ?? '—'} · {one.shippedOn} · {won(one.supplyAmount)}
      </label>)}
    </fieldset>}
    <div style={{ display: 'flex', gap: 8 }}>
      <label>{t('Issue date')}<input type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} /></label>
      <label>{t('Tax')}<select value={taxType} onChange={(event) => setTaxType(event.target.value as TaxType)}>
        {(['taxable', 'zero_rated', 'exempt'] as TaxType[]).map((type) => <option key={type} value={type}>{taxTypeText(type)}</option>)}
      </select></label>
    </div>
    <p aria-label={t('Invoice amounts')} style={{ margin: 0 }}>
      {t('Supply {supply} · Tax {tax} · Total {total}', { supply: won(totals.supply), tax: won(totals.tax), total: won(totals.total) })}</p>
    {issue.isError && <p role="alert">{errorMessage(issue.error)}</p>}
    {issue.isSuccess && <p role="status">{t('{number} issued.', { number: issue.data.invoiceNumber })}</p>}
    <button type="button" disabled={!partnerId || chosen.length === 0 || !issueDate || issue.isPending} onClick={() =>
      issue.mutate({ partnerId, shipmentIds: chosen, issueDate, taxType, note: null, requestId: requestId.current },
        { onSuccess: () => { requestId.current = newRequestId(); setChosen([]) } })}>{t('Issue invoice')}</button>
  </section>
}

function InvoiceList({ projectId }: { projectId: string }) {
  const query = useInvoicesQuery(projectId)
  const { cancel } = useInvoiceMutations(projectId)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [crediting, setCrediting] = useState<string | null>(null)
  const invoices = query.data ?? []
  const credited = invoices.find((one) => one.invoiceId === crediting) ?? null
  const [writingOff, setWritingOff] = useState<string | null>(null)
  const writtenOff = invoices.find((one) => one.invoiceId === writingOff) ?? null
  return <section aria-label={t('Invoice list')} style={{ overflowX: 'auto', display: 'grid', gap: 8 }}>
    {query.isPending && <p>{t('Loading invoices...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && invoices.length === 0 && <p className="inspector-hint">{t('No invoices yet.')}</p>}
    {invoices.length > 0 && <table aria-label={t('Invoices')} style={{ width: '100%', textAlign: 'left' }}>
      <thead><tr><th>{t('Number')}</th><th>{t('Customer')}</th><th>{t('Issue date')}</th><th>{t('Due date')}</th><th>{t('Supply')}</th>
        <th>{t('Tax')}</th><th>{t('Total')}</th><th>{t('Received')}</th><th>{t('Balance')}</th><th>{t('Status')}</th><th /></tr></thead>
      <tbody>{invoices.map((one) => <tr key={one.invoiceId} style={{ color: one.status === 'cancelled' ? '#6b7280' : undefined }}>
        <td>{one.invoiceNumber}</td><td>{one.partnerName}</td><td>{one.issueDate}</td><td>{one.dueDate}</td>
        <td>{won(one.supplyAmount)}</td><td>{won(one.taxAmount)}</td><td>{won(one.totalAmount)}</td>
        <td>{won(one.paidAmount)}</td><td>{won(one.balance)}</td>
        <td>{one.status === 'cancelled' ? t('Cancelled') : one.balance === 0 ? t('Paid in full') : t('Issued')}</td>
        <td style={{ display: 'flex', gap: 4 }}>
          <Link to={`/projects/${encodeURIComponent(projectId)}/billing/invoices/${encodeURIComponent(one.invoiceId)}`}>{t('Print')}</Link>
          <button type="button" aria-label={t('Credit returns on {number}', { number: one.invoiceNumber })}
            onClick={() => setCrediting(one.invoiceId)}>{t('Credit returns')}</button>
          <button type="button" aria-label={t('Write off {number}', { number: one.invoiceNumber })}
            onClick={() => setWritingOff(one.invoiceId)}>{t('Write off')}</button>
          {one.status === 'issued' && <>
            <input aria-label={t('Reason to cancel {number}', { number: one.invoiceNumber })} value={reasons[one.invoiceId] ?? ''}
              maxLength={500} style={{ width: 110 }} onChange={(event) => setReasons({ ...reasons, [one.invoiceId]: event.target.value })} />
            <button type="button" disabled={cancel.isPending || !(reasons[one.invoiceId] ?? '').trim()}
              onClick={() => cancel.mutate({ invoiceId: one.invoiceId, reason: (reasons[one.invoiceId] ?? '').trim() })}>
              {t('Cancel invoice')}</button>
          </>}
        </td>
      </tr>)}</tbody>
    </table>}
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
  return <section aria-label={t('Tax invoice export')} style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
    <h2 style={{ margin: 0, width: '100%' }}>{t('Tax invoice export')}</h2>
    <label>{t('From date')}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
    <label>{t('To date')}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    <button type="button" disabled={busy || !from || !to} onClick={() => void download()}>{t('Download CSV')}</button>
    {error && <p role="alert">{error}</p>}
  </section>
}
