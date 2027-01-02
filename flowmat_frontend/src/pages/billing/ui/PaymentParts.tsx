import { useRef, useState } from 'react'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import {
  agingTotals,
  methodText,
  openInvoices,
  parseWon,
  paymentDraft,
  sharesTotal,
  suggestAllocations,
  type AgingRow,
  type OpenInvoiceLike,
  type PaymentDraft,
  type PaymentForm,
} from '../model/paymentModel'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { DateInput } from '../../../shared/ui/DateInput'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import type { ReleaseInput } from '../../../entities/billing/api/useBilling'
import { askConfirm } from '../../../shared/ui/ask'
import { ClosedCancelNote, ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { inClosedMonth } from '../model/periodCloseModel'

export function newRequestId(prefix: string): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${prefix}-${Date.now()}-${Math.random()}`
}

const MONEY = ['invoiced', 'settled', 'balance', 'notDue', 'days1To30', 'days31To60', 'days61To90', 'over90', 'unapplied'] as const
const LATE = new Set<string>(['days1To30', 'days31To60', 'days61To90', 'over90'])

/** Which way the money goes: from customers, or to suppliers. The two are called differently. */
export type MoneySide = 'received' | 'paid'

function paymentWords(side: MoneySide) {
  return side === 'paid'
    ? { heading: t('Supplier payments'), list: t('Supplier payment list'), loading: t('Loading supplier payments...'),
      none: t('No supplier payments yet.'), noMatch: t('No supplier payments match.'),
      search: t('Search supplier payments'), fields: t('number, supplier or reference'), cancel: t('Cancel supplier payment'), record: t('Record supplier payment') }
    : { heading: t('Payments'), list: t('Payment list'), loading: t('Loading payments...'), none: t('No payments yet.'),
      noMatch: t('No payments match.'), search: t('Search payments'), fields: t('number, customer or payer'),
      cancel: t('Cancel payment'), record: t('Record payment') }
}

/** What each partner owes, or is owed, by days past due (ADR-057 decision 5, ADR-058 decision 6). */
export function AgingTable({ title, tableLabel, partyLabel, invoicedLabel, settledLabel, emptyText, rows, isPending, error, asOf, onAsOf }: {
  title: string; tableLabel: string; partyLabel: string; invoicedLabel: string; settledLabel: string; emptyText: string; rows: AgingRow[] | undefined
  isPending: boolean; error: unknown; asOf: string; onAsOf: (date: string) => void
}) {
  const totals = agingTotals(rows ?? [])
  return <section aria-label={title} className="ui-scroller">
    <div className="ui-flex-row ui-flex-row--end">
      <h2 className="ui-flush">{title}</h2>
      <label>{t('As of')}<DateInput value={asOf} onChange={onAsOf} /></label>
    </div>
    {isPending && <p>{t('Loading...')}</p>}
    {Boolean(error) && <p role="alert">{errorMessage(error)}</p>}
    {rows && rows.length === 0 && <p className="inspector-hint">{emptyText}</p>}
    {rows && rows.length > 0 && <table aria-label={tableLabel} data-width="full" data-align="right">
      <thead><tr><th className="ui-left">{partyLabel}</th><th>{invoicedLabel}</th><th>{settledLabel}</th>
        <th>{t('Balance')}</th><th>{t('Not due')}</th><th>{t('1–30 days')}</th><th>{t('31–60 days')}</th><th>{t('61–90 days')}</th>
        <th>{t('Over 90 days')}</th><th>{t('On no invoice')}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.partnerId}>
        <td className="ui-left">{row.partnerName}</td>
        {MONEY.map((field) => <td key={field} className={LATE.has(field) && row[field] > 0 ? 'billing-late' : undefined}>{won(row[field])}</td>)}
      </tr>)}</tbody>
      <tfoot><tr><th className="ui-left">{t('Total')}</th>{MONEY.map((field) => <th key={field}>{won(totals[field])}</th>)}</tr></tfoot>
    </table>}
  </section>
}

/**
 * Records money in or out for one partner and puts it on their open invoices, the ones that fall due first unless the shares are
 * changed (ADR-057 decision 3, ADR-058 decision 5). The shares shown are what is sent.
 */
export function RecordPaymentForm<M extends string>({ side, formLabel, partyLabel, choosePartyText, parties, invoices, methods, defaultMethod,
  dateLabel, referenceLabel, noOpenText, pending, error, recordedNumber, onRecord }: {
  side: MoneySide; formLabel: string; partyLabel: string; choosePartyText: string; parties: { partnerId: string; partnerName: string }[]
  invoices: OpenInvoiceLike[]; methods: M[]; defaultMethod: M; dateLabel: string; referenceLabel: string; noOpenText: string
  pending: boolean; error: unknown; recordedNumber: string | null; onRecord: (draft: PaymentDraft<M>, done: () => void) => void
}) {
  const [form, setForm] = useState<PaymentForm<M>>(() => ({ partnerId: '', date: localToday(new Date()), amount: '',
    method: defaultMethod, reference: '', note: '' }))
  const [shares, setShares] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const requestId = useRef(newRequestId('payment'))
  const closed = useClosedThrough()
  const open = openInvoices(invoices, form.partnerId)
  const amount = parseWon(form.amount) ?? 0
  // A new partner or amount fills the invoices that fall due first again; typed shares stay until then.
  const change = (next: PaymentForm<M>) => {
    setForm(next)
    if (next.partnerId !== form.partnerId || next.amount !== form.amount) {
      setShares(suggestAllocations(openInvoices(invoices, next.partnerId), parseWon(next.amount) ?? 0))
    }
  }
  const left = amount - sharesTotal(shares)
  const shown = problem ?? (error ? errorMessage(error) : null)

  return <form aria-label={formLabel} className="ui-stack--snug ui-page--start" onSubmit={(event) => {
    event.preventDefault()
    const { draft, error: why } = paymentDraft(form, open, shares, requestId.current)
    setProblem(why)
    if (draft) {
      onRecord(draft, () => {
        requestId.current = newRequestId('payment')
        setForm({ ...form, amount: '', reference: '', note: '' })
        setShares({})
      })
    }
  }}>
    <h2 className="ui-flush">{formLabel}</h2>
    <label>{partyLabel}<select value={form.partnerId} onChange={(event) => change({ ...form, partnerId: event.target.value })}>
      <option value="">{choosePartyText}</option>
      {parties.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    <div className="ui-flex-row">
      <label>{dateLabel}<input type="date" value={form.date} onChange={(event) => change({ ...form, date: event.target.value })} /></label>
      <label>{t('Amount (won)')}<input inputMode="numeric" value={form.amount} maxLength={22}
        onChange={(event) => change({ ...form, amount: event.target.value })} /></label>
    </div>
    <ClosedDateNote closedThrough={closed} date={form.date} />
    <div className="ui-flex-row">
      <label>{t('Method')}<select value={form.method} onChange={(event) => change({ ...form, method: event.target.value as M })}>
        {methods.map((method) => <option key={method} value={method}>{methodText(method as never)}</option>)}
      </select></label>
      <label>{referenceLabel}<input value={form.reference} maxLength={100} onChange={(event) => change({ ...form, reference: event.target.value })} /></label>
    </div>
    {form.partnerId && open.length === 0 && <p className="inspector-hint">{noOpenText}</p>}
    {open.length > 0 && <fieldset aria-label={t('Put it on invoices')} className="ui-stack--close">
      <legend>{t('Put it on invoices')}</legend>
      {open.map((one) => <label key={one.invoiceId} className="ui-choice">
        <span className="ui-field--rest">{t('{number} · due {date} · {balance} left', { number: one.invoiceNumber, date: one.dueDate, balance: won(one.balance) })}</span>
        <input aria-label={t('Amount on {number}', { number: one.invoiceNumber })} inputMode="numeric" data-width="money"
          value={shares[one.invoiceId] ?? ''} onChange={(event) => setShares({ ...shares, [one.invoiceId]: event.target.value })} />
      </label>)}
      <button type="button" onClick={() => setShares(suggestAllocations(open, amount))}>{t('Fill by due date')}</button>
    </fieldset>}
    <p aria-label={t('Left on no invoice')} className="ui-flush">{t('On no invoice: {amount}', { amount: won(Math.max(left, 0)) })}</p>
    <label>{t('Note')}<input value={form.note} maxLength={500} onChange={(event) => change({ ...form, note: event.target.value })} /></label>
    {shown && <p role="alert">{shown}</p>}
    {recordedNumber && <p role="status">{t('{number} recorded.', { number: recordedNumber })}</p>}
    <button type="submit" disabled={pending}>{paymentWords(side).record}</button>
  </form>
}

export interface PaymentRow {
  paymentId: string
  paymentNumber: string
  partnerName: string
  date: string
  amount: number
  unapplied: number
  refunded?: number
  method: string
  reference: string | null
  status: 'recorded' | 'cancelled'
  allocations: { invoiceId: string; invoiceNumber: string | null; amount: number; live: boolean }[]
}

/** What a payment has on each invoice now; a part released and the rest kept are one amount. */
export function onInvoices(allocations: PaymentRow['allocations']): { invoiceId: string; invoiceNumber: string; amount: number }[] {
  const found = new Map<string, { invoiceId: string; invoiceNumber: string; amount: number }>()
  for (const row of allocations) {
    if (!row.live) continue
    const one = found.get(row.invoiceId) ?? { invoiceId: row.invoiceId, invoiceNumber: row.invoiceNumber ?? '—', amount: 0 }
    found.set(row.invoiceId, { ...one, amount: one.amount + row.amount })
  }
  return [...found.values()]
}

/** The one invoice being taken off a payment: what was typed, and the id that amount is sent with. */
interface ReleaseForm {
  paymentId: string
  invoiceId: string
  typed: string
  requestId: string
}

/** The invoices a payment is on, and a way to take its money back off one of them (ADR-092): shown first, then confirmed. */
function ReleaseFrom({ payment, open, releasing, onOpen, onRelease }: {
  payment: PaymentRow; open: ReleaseForm | null; releasing: boolean; onOpen: (next: ReleaseForm | null) => void
  onRelease: (input: ReleaseInput, done: () => void) => void
}) {
  const rows = onInvoices(payment.allocations)
  if (rows.length === 0) return '—'
  const chosen = rows.find((row) => row.invoiceId === open?.invoiceId) ?? null
  // Nothing typed releases all that is on the invoice.
  const amount = !open || !chosen ? null : open.typed.trim() === '' ? chosen.amount : parseWon(open.typed)
  const fits = chosen != null && amount != null && amount > 0 && amount <= chosen.amount
  const offset = payment.method === 'offset'
  const send = () => {
    if (!open || !chosen || !fits) return
    const message = t('{amount} comes off {invoice}, which is owed that much again. The money stays on {payment}, on no invoice.',
      { amount: won(amount), invoice: chosen.invoiceNumber, payment: payment.paymentNumber })
    const release = { paymentId: payment.paymentId, invoiceId: chosen.invoiceId, amount, requestId: open.requestId }
    void askConfirm({
      message: offset ? `${message} ${t('The return credit this offset used stays used.')}` : message,
      action: t('Release from invoice'), danger: true,
    }).then((yes) => { if (yes) onRelease(release, () => onOpen(null)) })
  }
  return <>
    <span>{rows.map((row) => `${row.invoiceNumber} ${won(row.amount)}`).join(', ')}</span>
    {payment.status === 'recorded' && rows.map((row) => {
      const name = t('Release {invoice} from {payment}', { invoice: row.invoiceNumber, payment: payment.paymentNumber })
      if (!chosen || chosen.invoiceId !== row.invoiceId) {
        return <button key={row.invoiceId} type="button" data-act="tiny" aria-label={name}
          onClick={() => onOpen({ paymentId: payment.paymentId, invoiceId: row.invoiceId, typed: '',
            requestId: newRequestId('release') })}>{t('Release {invoice}', { invoice: row.invoiceNumber })}</button>
      }
      return <div key={row.invoiceId} role="group" aria-label={name} className="ui-stack--close">
        <label>{t('Amount (won)')}<input inputMode="numeric" data-width="money" value={open!.typed} maxLength={22}
          placeholder={won(row.amount)}
          onChange={(event) => onOpen({ ...open!, typed: event.target.value, requestId: newRequestId('release') })} /></label>
        <p className="inspector-hint ui-flush">{fits
          ? t('Leave it empty to release all {amount}.', { amount: won(row.amount) })
          : t('Give whole won, more than 0 and at most {amount}.', { amount: won(row.amount) })}</p>
        {offset && <p className="inspector-hint ui-flush">{t('The return credit this offset used stays used.')}</p>}
        <span className="ui-cluster">
          <button type="button" disabled={releasing || !fits} onClick={send}>{t('Release it')}</button>
          <button type="button" onClick={() => onOpen(null)}>{t('Close')}</button>
        </span>
      </div>
    })}
  </>
}

/** What the payment list is narrowed to; the server does the finding (ADR-103). */
export function usePaymentFinding() {
  const search = useSearchText()
  const [open, setOpen] = useState(false)
  return { search, open, setOpen, filter: { q: search.text, open } }
}

/** Payments with the invoices they are on; what is left goes on invoices later, and a payment is cancelled with a reason. */
export function PaymentTable({ side, partyLabel, dateLabel, rows, finding, more, isPending, error, applying, cancelling, releasing, failure, onApply,
  onCancel, onRelease }: {
  side: MoneySide; partyLabel: string; dateLabel: string; rows: PaymentRow[] | undefined
  finding: ReturnType<typeof usePaymentFinding>; more: Parameters<typeof MoreRows>[0]['query']; isPending: boolean; error: unknown; applying: boolean
  cancelling: boolean; failure: unknown; onApply: (paymentId: string, requestId: string, done: () => void) => void
  onCancel: (paymentId: string, reason: string) => void
  releasing: boolean; onRelease: (input: ReleaseInput, done: () => void) => void
}) {
  const [release, setRelease] = useState<ReleaseForm | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const applyIds = useRef<Record<string, string>>({})
  const closed = useClosedThrough()
  const words = paymentWords(side)
  return <section aria-label={words.heading} className="ui-scroller">
    <h2 className="ui-flush">{words.heading}</h2>
    <div className="ui-wrap-row">
      <SearchBox label={words.search} placeholder={words.fields} search={finding.search} />
      <label className="ui-caption"><input type="checkbox" checked={finding.open} onChange={(event) => finding.setOpen(event.target.checked)} />{' '}
        {t('Only with money on no invoice')}</label>
    </div>
    {isPending && <p>{words.loading}</p>}
    {Boolean(error) && <p role="alert">{errorMessage(error)}</p>}
    {rows && rows.length === 0 && (finding.open || finding.filter.q
      ? <p className="inspector-hint">{words.noMatch}{' '}
        <button type="button" onClick={() => { finding.setOpen(false); finding.search.clear() }}>{t('Clear the filter')}</button></p>
      : <p className="inspector-hint">{words.none}</p>)}
    {rows && rows.length > 0 && <table aria-label={words.list} className="billing-documents" data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{partyLabel}</th><th>{dateLabel}</th><th className="num">{t('Amount')}</th><th>{t('On invoices')}</th>
        <th className="num">{t('On no invoice')}</th><th>{t('Method')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{rows.map((one) => <tr key={one.paymentId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td className="ui-nowrap-text">{one.paymentNumber}</td><td>{one.partnerName}</td><td className="ui-nowrap-text">{one.date}</td><td className="num">{won(one.amount)}</td>
        <td><ReleaseFrom payment={one} open={release?.paymentId === one.paymentId ? release : null} releasing={releasing}
          onOpen={(next) => setRelease(next)} onRelease={onRelease} /></td>
        <td className="num">{won(one.unapplied)}{(one.refunded ?? 0) > 0 &&
          <div className="inspector-hint">{t('{amount} came back', { amount: won(one.refunded!) })}</div>}</td><td>{methodText(one.method as never)}{one.reference ? ` · ${one.reference}` : ''}</td>
        <td><StatusMark tone={one.status === 'recorded' ? 'good' : 'off'}>{one.status === 'recorded' ? t('Recorded') : t('Cancelled')}</StatusMark></td>
        <td className="ui-cluster">
          {one.status === 'recorded' && one.unapplied > 0 && <button type="button" disabled={applying} onClick={() => {
            applyIds.current[one.paymentId] ??= newRequestId('apply')
            onApply(one.paymentId, applyIds.current[one.paymentId], () => { delete applyIds.current[one.paymentId] })
          }}>{t('Put on invoices')}</button>}
          {one.status === 'recorded' && <>
            {inClosedMonth(closed, one.date) ? <ClosedCancelNote closedThrough={closed!} /> : <>
              <input aria-label={t('Reason to cancel {number}', { number: one.paymentNumber })} value={reasons[one.paymentId] ?? ''}
                maxLength={500} data-width="reason" placeholder={t('Reason to cancel')}
                onChange={(event) => setReasons({ ...reasons, [one.paymentId]: event.target.value })} />
              <button type="button" disabled={cancelling || !(reasons[one.paymentId] ?? '').trim()}
                onClick={() => onCancel(one.paymentId, (reasons[one.paymentId] ?? '').trim())}>{words.cancel}</button>
            </>}
          </>}
        </td>
      </tr>)}</tbody>
    </table>}
    <MoreRows query={more} shown={rows?.length ?? 0} />
    {Boolean(failure) && <p role="alert">{errorMessage(failure)}</p>}
  </section>
}
