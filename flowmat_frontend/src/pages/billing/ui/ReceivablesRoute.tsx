import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  useCustomerPaymentsQuery,
  useInvoicesQuery,
  usePaymentMutations,
  useReceivablesQuery,
  type PaymentMethod,
} from '../../../entities/billing/api/useBilling'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import {
  methodText,
  openInvoices,
  parseWon,
  PAYMENT_METHODS,
  paymentPayload,
  receivableTotals,
  sharesTotal,
  suggestAllocations,
  type PaymentForm,
} from '../model/paymentModel'
import './billing.css'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `payment-${Date.now()}-${Math.random()}`
}

/**
 * What customers owe and the money they sent (docs/architecture/adr/ADR-057-customer-payments.md): balances by days past due,
 * payments put on the invoices that fall due first unless named otherwise, and money on no invoice yet.
 */
export function ReceivablesRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  return <div className="billing-route">
    <Link to={`/projects/${encodeURIComponent(projectId)}/billing`} style={{ fontSize: 13, color: 'var(--accent)' }}>{t('Back to invoices')}</Link>
    <h1>{t('Receivables')}</h1>
    <p className="inspector-hint">{t('What each customer owes, by how long it is past due. Record money as it comes in; it pays the invoices that fall due first unless you say otherwise.')}</p>
    <div className="billing-layout">
      <div style={{ minWidth: 0, display: 'grid', gap: 16, alignContent: 'start' }}>
        <ReceivableTable projectId={projectId} />
        <PaymentList projectId={projectId} />
      </div>
      <RecordPayment projectId={projectId} />
    </div>
  </div>
}

function ReceivableTable({ projectId }: { projectId: string }) {
  const [asOf, setAsOf] = useState(() => localToday(new Date()))
  const query = useReceivablesQuery(projectId, asOf)
  const rows = query.data ?? []
  const totals = receivableTotals(rows)
  const money = ['invoiced', 'received', 'balance', 'notDue', 'days1To30', 'days31To60', 'days61To90', 'over90', 'unapplied'] as const
  return <section aria-label={t('What customers owe')} style={{ overflowX: 'auto' }}>
    <div style={{ display: 'flex', gap: 8, alignItems: 'end' }}>
      <h2 style={{ margin: 0 }}>{t('What customers owe')}</h2>
      <label>{t('As of')}<input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} /></label>
    </div>
    {query.isPending && <p>{t('Loading receivables...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('Nobody owes anything.')}</p>}
    {rows.length > 0 && <table aria-label={t('Receivables')} style={{ width: '100%', textAlign: 'right' }}>
      <thead><tr><th style={{ textAlign: 'left' }}>{t('Customer')}</th><th>{t('Invoiced')}</th><th>{t('Received')}</th>
        <th>{t('Balance')}</th><th>{t('Not due')}</th><th>{t('1–30 days')}</th><th>{t('31–60 days')}</th><th>{t('61–90 days')}</th>
        <th>{t('Over 90 days')}</th><th>{t('On no invoice')}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.partnerId}>
        <td style={{ textAlign: 'left' }}>{row.partnerName}</td>
        {money.map((field) => <td key={field} className={field.startsWith('days') || field === 'over90' ? (row[field] > 0 ? 'billing-late' : undefined)
          : undefined}>{won(row[field])}</td>)}
      </tr>)}</tbody>
      <tfoot><tr><th style={{ textAlign: 'left' }}>{t('Total')}</th>{money.map((field) => <th key={field}>{won(totals[field])}</th>)}</tr></tfoot>
    </table>}
  </section>
}

function RecordPayment({ projectId }: { projectId: string }) {
  const customers = (usePartnersQuery(projectId).data ?? []).filter((one) => one.customer)
  const invoices = useInvoicesQuery(projectId).data ?? []
  const { record } = usePaymentMutations(projectId)
  const [form, setForm] = useState<PaymentForm>(() => ({ partnerId: '', receivedOn: localToday(new Date()), amount: '',
    method: 'bank_transfer', reference: '', note: '' }))
  const [shares, setShares] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(newRequestId())
  const open = openInvoices(invoices, form.partnerId)
  const amount = parseWon(form.amount) ?? 0
  // A new customer or amount fills the invoices that fall due first again; typed shares stay until then.
  const change = (next: PaymentForm) => {
    setForm(next)
    if (next.partnerId !== form.partnerId || next.amount !== form.amount) {
      setShares(suggestAllocations(openInvoices(invoices, next.partnerId), parseWon(next.amount) ?? 0))
    }
  }
  const left = amount - sharesTotal(shares)

  return <form aria-label={t('Record a payment')} style={{ display: 'grid', gap: 6, alignContent: 'start' }} onSubmit={(event) => {
    event.preventDefault()
    const payload = paymentPayload(form, open, shares, requestId.current)
    setError(payload.error)
    if (payload.input) {
      record.mutate(payload.input, { onSuccess: () => {
        requestId.current = newRequestId()
        setForm({ ...form, amount: '', reference: '', note: '' })
        setShares({})
      } })
    }
  }}>
    <h2 style={{ margin: 0 }}>{t('Record a payment')}</h2>
    <label>{t('Customer')}<select value={form.partnerId} onChange={(event) => change({ ...form, partnerId: event.target.value })}>
      <option value="">{t('Choose a customer')}</option>
      {customers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    <div style={{ display: 'flex', gap: 8 }}>
      <label>{t('Received on')}<input type="date" value={form.receivedOn} onChange={(event) => change({ ...form, receivedOn: event.target.value })} /></label>
      <label>{t('Amount (won)')}<input inputMode="numeric" value={form.amount} maxLength={22}
        onChange={(event) => change({ ...form, amount: event.target.value })} /></label>
    </div>
    <div style={{ display: 'flex', gap: 8 }}>
      <label>{t('Method')}<select value={form.method} onChange={(event) => change({ ...form, method: event.target.value as PaymentMethod })}>
        {PAYMENT_METHODS.map((method) => <option key={method} value={method}>{methodText(method)}</option>)}
      </select></label>
      <label>{t('Payer or memo')}<input value={form.reference} maxLength={100} onChange={(event) => change({ ...form, reference: event.target.value })} /></label>
    </div>
    {form.partnerId && open.length === 0 && <p className="inspector-hint">{t('This customer has no invoice left to pay; the money stays on no invoice until one is issued.')}</p>}
    {open.length > 0 && <fieldset aria-label={t('Put it on invoices')} style={{ display: 'grid', gap: 2 }}>
      <legend>{t('Put it on invoices')}</legend>
      {open.map((one) => <label key={one.invoiceId} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('{number} · due {date} · {balance} left', { number: one.invoiceNumber, date: one.dueDate, balance: won(one.balance) })}</span>
        <input aria-label={t('Amount on {number}', { number: one.invoiceNumber })} inputMode="numeric" style={{ width: 110 }}
          value={shares[one.invoiceId] ?? ''} onChange={(event) => setShares({ ...shares, [one.invoiceId]: event.target.value })} />
      </label>)}
      <button type="button" onClick={() => setShares(suggestAllocations(open, amount))}>{t('Fill by due date')}</button>
    </fieldset>}
    <p aria-label={t('Left on no invoice')} style={{ margin: 0 }}>{t('On no invoice: {amount}', { amount: won(Math.max(left, 0)) })}</p>
    <label>{t('Note')}<input value={form.note} maxLength={500} onChange={(event) => change({ ...form, note: event.target.value })} /></label>
    {(error ?? (record.isError ? errorMessage(record.error) : null)) && <p role="alert">{error ?? errorMessage(record.error)}</p>}
    {record.isSuccess && <p role="status">{t('{number} recorded.', { number: record.data.paymentNumber })}</p>}
    <button type="submit" disabled={record.isPending}>{t('Record payment')}</button>
  </form>
}

function PaymentList({ projectId }: { projectId: string }) {
  const query = useCustomerPaymentsQuery(projectId)
  const { apply, cancel } = usePaymentMutations(projectId)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const applyIds = useRef<Record<string, string>>({})
  const payments = query.data ?? []
  return <section aria-label={t('Payments')} style={{ overflowX: 'auto' }}>
    <h2 style={{ margin: 0 }}>{t('Payments')}</h2>
    {query.isPending && <p>{t('Loading payments...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && payments.length === 0 && <p className="inspector-hint">{t('No payments yet.')}</p>}
    {payments.length > 0 && <table aria-label={t('Payment list')} style={{ width: '100%', textAlign: 'left' }}>
      <thead><tr><th>{t('Number')}</th><th>{t('Customer')}</th><th>{t('Received on')}</th><th>{t('Amount')}</th><th>{t('On invoices')}</th>
        <th>{t('On no invoice')}</th><th>{t('Method')}</th><th>{t('Status')}</th><th /></tr></thead>
      <tbody>{payments.map((one) => <tr key={one.paymentId} style={{ color: one.status === 'cancelled' ? '#6b7280' : undefined }}>
        <td>{one.paymentNumber}</td><td>{one.partnerName}</td><td>{one.receivedOn}</td><td>{won(one.amount)}</td>
        <td>{one.allocations.filter((row) => row.live).map((row) => `${row.invoiceNumber ?? '—'} ${won(row.amount)}`).join(', ') || '—'}</td>
        <td>{won(one.unapplied)}</td><td>{methodText(one.method)}{one.reference ? ` · ${one.reference}` : ''}</td>
        <td>{one.status === 'recorded' ? t('Recorded') : t('Cancelled')}</td>
        <td style={{ display: 'flex', gap: 4 }}>
          {one.status === 'recorded' && one.unapplied > 0 && <button type="button" disabled={apply.isPending} onClick={() => {
            applyIds.current[one.paymentId] ??= newRequestId()
            apply.mutate({ paymentId: one.paymentId, requestId: applyIds.current[one.paymentId] },
              { onSettled: () => { delete applyIds.current[one.paymentId] } })
          }}>{t('Put on invoices')}</button>}
          {one.status === 'recorded' && <>
            <input aria-label={t('Reason to cancel {number}', { number: one.paymentNumber })} value={reasons[one.paymentId] ?? ''}
              maxLength={500} style={{ width: 110 }} onChange={(event) => setReasons({ ...reasons, [one.paymentId]: event.target.value })} />
            <button type="button" disabled={cancel.isPending || !(reasons[one.paymentId] ?? '').trim()}
              onClick={() => cancel.mutate({ paymentId: one.paymentId, reason: (reasons[one.paymentId] ?? '').trim() })}>
              {t('Cancel payment')}</button>
          </>}
        </td>
      </tr>)}</tbody>
    </table>}
    {apply.isError && <p role="alert">{errorMessage(apply.error)}</p>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
  </section>
}
