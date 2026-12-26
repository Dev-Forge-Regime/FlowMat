import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SalesInvoiceDto } from '../../../entities/billing/api/useBilling'
import { useAllowanceLinesQuery, useAllowancePreviewQuery, useCreditNoteMutations,
  useCreditNotesQuery } from '../../../entities/billing/api/useCreditNotes'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import { allowanceEntry, leftToCredit, rateInHundredths, spreadRate } from '../model/creditNoteModel'
import { ClosedDateNote, useClosedThrough } from './ClosedMonth'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `allowance-${Date.now()}-${Math.random()}`
}

/**
 * Takes a price reduction off lines of an issued invoice, with nothing coming back (docs/architecture/adr/ADR-094-sales-allowances.md):
 * a supply amount per line, up to what the line has left; the tax and what is still owed follow as for returns.
 */
export function AllowanceForm({ projectId, invoice }: { projectId: string; invoice: SalesInvoiceDto }) {
  const lines = useAllowanceLinesQuery(invoice.invoiceId)
  const { issue } = useCreditNoteMutations(projectId)
  const notes = useCreditNotesQuery(projectId, invoice.invoiceId)
  const [typed, setTyped] = useState<Record<string, string>>({})
  /** One rate for the whole invoice; while it is filled the line amounts are worked out from it (ADR-104). */
  const [rate, setRate] = useState('')
  /** The reason last suggested from a rate; only that, or an empty one, is ever written over. */
  const suggested = useRef('')
  const [issueDate, setIssueDate] = useState(() => localToday(new Date()))
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [freed, setFreed] = useState(0)
  const requestId = useRef(newRequestId())
  const closed = useClosedThrough()
  const rows = lines.data ?? []
  const spread = rate.trim() ? spreadRate(rows, rate) : null
  const amounts = rate.trim() ? spread ?? {} : typed
  const entry = allowanceEntry(rows, amounts, invoice.taxType, leftToCredit(invoice, notes.data ?? []))
  const over = entry.error == null && entry.total > invoice.balance
  const preview = useAllowancePreviewQuery(invoice.invoiceId, entry.allowances, over)
  const plan = over && preview.data?.releasable ? preview.data : null
  const shown = problem ?? (issue.isError ? errorMessage(issue.error) : null)

  function suggest(next: string) {
    const was = suggested.current
    suggested.current = next
    setReason((now) => (now.trim() === '' || now === was ? next : now))
  }

  function typeRate(text: string) {
    setProblem(null)
    // Cleared, the amounts the rate filled go with it.
    setTyped({})
    setRate(text)
    suggest(rateInHundredths(text) === null ? '' : t('{rate}% off the whole invoice', { rate: text.trim().replace(/\.$/, '') }))
  }

  /** A line typed by hand starts from what is shown, and the rate no longer says what the lines come to. */
  function typeLine(lineId: string, text: string) {
    setProblem(null)
    setTyped({ ...amounts, [lineId]: text })
    if (rate) suggest('')
    setRate('')
  }

  function submit() {
    const why = entry.error ?? (!issueDate ? t('Give the date.') : !reason.trim() ? t('Say why the invoice is reduced.')
      : over && !plan ? t('Only what is still owed can be credited; release a payment from the invoice first.') : null)
    setProblem(why)
    if (why) return
    const releases = plan?.releases.map((one) => ({ paymentId: one.paymentId, amount: one.amount })) ?? []
    setFreed(0)
    issue.mutate({ invoiceId: invoice.invoiceId, allowances: entry.allowances, issueDate, reason: reason.trim(),
      requestId: requestId.current, ...(releases.length > 0 ? { releases } : {}) }, { onSuccess: () => {
      setFreed(releases.reduce((sum, one) => sum + one.amount, 0))
      requestId.current = newRequestId()
      setTyped({})
      setRate('')
      setReason('')
    } })
  }

  return <fieldset aria-label={t('Price reduction')} className="ui-stack--close">
    <legend>{t('Price reduction')}</legend>
    {lines.isError && <p role="alert">{errorMessage(lines.error)}</p>}
    {rows.length > 0 && <label className="ui-choice">
      <span className="ui-field--rest">{t('Rate off the whole invoice (%)')}</span>
      <input aria-label={t('Rate off the whole invoice (%)')} inputMode="decimal" data-width="money" maxLength={6} value={rate}
        onChange={(event) => typeRate(event.target.value)} />
    </label>}
    {rate.trim() !== '' && spread === null && <p className="inspector-hint ui-flush">{t('A rate is more than 0 and at most 100, with up to two decimals.')}</p>}
    {rows.map((line) => <label key={line.invoiceLineId} className="ui-choice">
      <span className="ui-field--rest">{t('{n}. {item} · billed {billed} · {left} left', { n: line.lineNo,
        item: line.itemName, billed: won(line.supplyAmount), left: won(line.leftSupply) })}</span>
      <input aria-label={t('Amount off line {n}', { n: line.lineNo })} inputMode="numeric" data-width="money" maxLength={22}
        disabled={line.leftSupply <= 0} value={amounts[line.invoiceLineId] ?? ''}
        onChange={(event) => typeLine(line.invoiceLineId, event.target.value)} />
    </label>)}
    <span aria-label={t('Credit amounts')}>{t('Supply {supply} · Tax {tax} · Total {total}', { supply: won(entry.supply),
      tax: won(entry.tax), total: won(entry.total) })}</span>
    <div className="ui-flex-row">
      <label>{t('Issue date')}<input type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} /></label>
      <label className="ui-field--rest">{t('Reason')}<input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
    </div>
    <ClosedDateNote closedThrough={closed} date={issueDate} />
    {plan && <div aria-label={t('Payments to release')} role="group" className="ui-stack--close">
      <p className="ui-flush">{t('{shortfall} more than is still owed. These payments come off the invoice first:',
        { shortfall: won(plan.shortfall) })}</p>
      <ul className="ui-flush">
        {plan.releases.map((one) => <li key={one.paymentId}>{t('{number} of {date}: {amount} of the {on} on this invoice',
          { number: one.paymentNumber, date: one.receivedOn, amount: won(one.amount), on: won(one.onInvoice) })}</li>)}
      </ul>
      <p className="inspector-hint ui-flush">{t('The money stays on the payment, on no invoice. Nothing is refunded by itself.')}</p>
    </div>}
    {over && preview.data && !preview.data.releasable &&
      <p className="ui-flush">{t('Too little is paid on this invoice to make room; cancel a write-off of it first.')}</p>}
    {over && preview.isError && <p role="alert">{errorMessage(preview.error)}</p>}
    <button type="button" data-align="start" disabled={issue.isPending || (over && preview.isFetching)} onClick={submit}>
      {plan ? t('Release payments and issue price reduction') : t('Issue price reduction')}</button>
    {shown && <p role="alert">{shown}</p>}
    {freed > 0 && <p role="status">{t('{amount} is now on no invoice.', { amount: won(freed) })}{' '}
      <Link to={`/projects/${projectId}/billing/receivables`}>{t('Refund it or put it on another invoice in Receivables')}</Link></p>}
  </fieldset>
}
