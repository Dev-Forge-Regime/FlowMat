import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SalesInvoiceDto } from '../../../entities/billing/api/useBilling'
import { useCreditCandidatesQuery, useCreditNoteMutations, useCreditNotesQuery, useCreditPreviewQuery } from '../../../entities/billing/api/useCreditNotes'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import { creditNotePayload, creditTotals, leftToCredit } from '../model/creditNoteModel'
import { AllowanceForm } from './AllowanceForm'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { ClosedCancelNote, ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { inClosedMonth } from '../model/periodCloseModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `credit-${Date.now()}-${Math.random()}`
}

/**
 * Takes customer returns off an issued invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md): the returns that came back
 * for good, at the invoice's prices, up to what is still owed; or a price reduction with nothing coming back (ADR-094). Below, the invoice's credit notes, each with a way to cancel it.
 */
export function CreditNotePanel({ projectId, invoice, onClose }: { projectId: string; invoice: SalesInvoiceDto; onClose: () => void }) {
  const candidates = useCreditCandidatesQuery(invoice.status === 'issued' ? invoice.invoiceId : null)
  const notes = useCreditNotesQuery(projectId, invoice.invoiceId)
  const { issue, cancel } = useCreditNoteMutations(projectId)
  const [chosen, setChosen] = useState<string[]>([])
  const [issueDate, setIssueDate] = useState(() => localToday(new Date()))
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const requestId = useRef(newRequestId())
  const closed = useClosedThrough()
  const rows = candidates.data ?? []
  const totals = creditTotals(rows, chosen, invoice.taxType, leftToCredit(invoice, notes.data ?? []))
  const shown = problem ?? (issue.isError ? errorMessage(issue.error) : null)
  // More than is still owed: the server says which payments would be taken off the invoice to make room (ADR-092).
  const over = chosen.length > 0 && totals.total > invoice.balance
  const preview = useCreditPreviewQuery(invoice.invoiceId, chosen, over)
  const plan = over && preview.data?.releasable ? preview.data : null
  /** What the last credit note left on no invoice. */
  const [freed, setFreed] = useState(0)
  const [reducing, setReducing] = useState(false)

  function submit() {
    const releases = plan?.releases.map((one) => ({ paymentId: one.paymentId, amount: one.amount })) ?? []
    const payload = creditNotePayload(invoice.invoiceId, chosen, issueDate, reason, totals.total, invoice.balance, requestId.current,
      releases)
    setProblem(payload.error)
    if (!payload.input) return
    setFreed(0)
    issue.mutate(payload.input, { onSuccess: () => {
      setFreed(releases.reduce((sum, one) => sum + one.amount, 0))
      requestId.current = newRequestId()
      setChosen([])
      setReason('')
    } })
  }

  return <section aria-label={t('Credit notes for {number}', { number: invoice.invoiceNumber })} className="ui-stack--snug billing-panel">
    <h2 className="ui-panel-title">{t('Credit notes for {number}', { number: invoice.invoiceNumber })}</h2>
    <p className="inspector-hint ui-flush">{t('Goods the customer sent back for good come off the invoice at its prices, up to what is still owed.')}</p>
    {candidates.isSuccess && rows.length === 0 && invoice.status === 'issued' &&
      <p className="inspector-hint">{t('No return of this invoice is left to credit.')}</p>}
    {rows.length > 0 && <fieldset aria-label={t('Returns to credit')} className="ui-stack--close">
      <legend>{t('Returns to credit')}</legend>
      {rows.map((one) => <label key={one.returnId} className="ui-choice">
        <input type="checkbox" checked={chosen.includes(one.returnId)}
          onChange={(event) => setChosen(event.target.checked ? [...chosen, one.returnId] : chosen.filter((id) => id !== one.returnId))} />
        {`${one.returnNumber} · ${one.shipmentNumber} · ${one.itemCode} · ${formatQty(one.quantity)} ${one.unitCode ?? ''} · ${won(one.supplyAmount)}`}
      </label>)}
      <span aria-label={t('Credit amounts')}>{t('Supply {supply} · Tax {tax} · Total {total}', { supply: won(totals.supply),
        tax: won(totals.tax), total: won(totals.total) })}</span>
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
        {plan ? t('Release payments and issue credit note') : t('Issue credit note')}</button>
    </fieldset>}
    {shown && <p role="alert">{shown}</p>}
    {freed > 0 && <p role="status">{t('{amount} is now on no invoice.', { amount: won(freed) })}{' '}
      <Link to={`/projects/${projectId}/billing/receivables`}>{t('Refund it or put it on another invoice in Receivables')}</Link></p>}
    {invoice.status === 'issued' && !reducing &&
      <button type="button" data-align="start" onClick={() => setReducing(true)}>{t('Reduce the price instead')}</button>}
    {invoice.status === 'issued' && reducing && <AllowanceForm projectId={projectId} invoice={invoice} />}
    {(notes.data ?? []).length > 0 && <table aria-label={t('Credit notes')} data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Issue date')}</th><th>{t('Total')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{(notes.data ?? []).map((one) => <tr key={one.creditNoteId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td>{one.creditNumber}{one.kind === 'allowance' ? ` · ${t('Price reduction')}` : ''}</td><td>{one.issueDate}</td><td>{won(one.totalAmount)}</td>
        <td><StatusMark tone={one.status === 'issued' ? 'good' : 'off'}>{one.status === 'issued' ? t('Issued') : t('Cancelled')}</StatusMark></td>
        <td className="ui-cluster">
          <Link aria-label={t('Print {number}', { number: one.creditNumber })}
            to={`/projects/${encodeURIComponent(projectId)}/billing/invoices/${encodeURIComponent(invoice.invoiceId)}/credit-notes/${encodeURIComponent(one.creditNoteId)}`}>
            {t('Print')}</Link>
          {one.status === 'issued' && <>
          {inClosedMonth(closed, one.issueDate) ? <ClosedCancelNote closedThrough={closed!} /> : <>
            <input aria-label={t('Reason to cancel {number}', { number: one.creditNumber })} value={reasons[one.creditNoteId] ?? ''}
              maxLength={500} data-width="reason" placeholder={t('Reason to cancel')}
              onChange={(event) => setReasons({ ...reasons, [one.creditNoteId]: event.target.value })} />
            <button type="button" disabled={cancel.isPending || !(reasons[one.creditNoteId] ?? '').trim()}
              onClick={() => cancel.mutate({ creditNoteId: one.creditNoteId, reason: (reasons[one.creditNoteId] ?? '').trim() })}>
              {t('Cancel credit note')}</button>
          </>}
          </>}
        </td>
      </tr>)}</tbody>
    </table>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
    <button type="button" data-align="start" onClick={onClose}>{t('Close')}</button>
  </section>
}
