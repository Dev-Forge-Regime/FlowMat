import { useRef, useState } from 'react'
import type { SalesInvoiceDto } from '../../../entities/billing/api/useBilling'
import { useCreditCandidatesQuery, useCreditNoteMutations, useCreditNotesQuery } from '../../../entities/billing/api/useCreditNotes'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import { creditNotePayload, creditTotals } from '../model/creditNoteModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `credit-${Date.now()}-${Math.random()}`
}

/**
 * Takes customer returns off an issued invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md): the returns that came back
 * for good, at the invoice's prices, up to what is still owed. Below, the invoice's credit notes, each with a way to cancel it.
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
  const rows = candidates.data ?? []
  const totals = creditTotals(rows, chosen, invoice.taxType)
  const shown = problem ?? (issue.isError ? errorMessage(issue.error) : null)

  function submit() {
    const payload = creditNotePayload(invoice.invoiceId, chosen, issueDate, reason, totals.total, invoice.balance, requestId.current)
    setProblem(payload.error)
    if (!payload.input) return
    issue.mutate(payload.input, { onSuccess: () => {
      requestId.current = newRequestId()
      setChosen([])
      setReason('')
    } })
  }

  return <section aria-label={t('Credit notes for {number}', { number: invoice.invoiceNumber })} style={{ display: 'grid', gap: 6 }}>
    <h2 style={{ margin: 0, fontSize: 16 }}>{t('Credit notes for {number}', { number: invoice.invoiceNumber })}</h2>
    <p className="inspector-hint" style={{ margin: 0 }}>{t('Goods the customer sent back for good come off the invoice at its prices, up to what is still owed.')}</p>
    {candidates.isSuccess && rows.length === 0 && invoice.status === 'issued' &&
      <p className="inspector-hint">{t('No return of this invoice is left to credit.')}</p>}
    {rows.length > 0 && <fieldset aria-label={t('Returns to credit')} style={{ display: 'grid', gap: 2 }}>
      <legend>{t('Returns to credit')}</legend>
      {rows.map((one) => <label key={one.returnId} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input type="checkbox" checked={chosen.includes(one.returnId)}
          onChange={(event) => setChosen(event.target.checked ? [...chosen, one.returnId] : chosen.filter((id) => id !== one.returnId))} />
        {`${one.returnNumber} · ${one.shipmentNumber} · ${one.itemCode} · ${formatQty(one.quantity)} ${one.unitCode ?? ''} · ${won(one.supplyAmount)}`}
      </label>)}
      <span aria-label={t('Credit amounts')}>{t('Supply {supply} · Tax {tax} · Total {total}', { supply: won(totals.supply),
        tax: won(totals.tax), total: won(totals.total) })}</span>
      <div style={{ display: 'flex', gap: 8 }}>
        <label>{t('Issue date')}<input type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} /></label>
        <label style={{ flex: 1 }}>{t('Reason')}<input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
      </div>
      <button type="button" style={{ justifySelf: 'start' }} disabled={issue.isPending} onClick={submit}>{t('Issue credit note')}</button>
    </fieldset>}
    {shown && <p role="alert">{shown}</p>}
    {(notes.data ?? []).length > 0 && <table aria-label={t('Credit notes')} style={{ width: '100%', textAlign: 'left' }}>
      <thead><tr><th>{t('Number')}</th><th>{t('Issue date')}</th><th>{t('Total')}</th><th>{t('Status')}</th><th /></tr></thead>
      <tbody>{(notes.data ?? []).map((one) => <tr key={one.creditNoteId} style={{ color: one.status === 'cancelled' ? '#6b7280' : undefined }}>
        <td>{one.creditNumber}</td><td>{one.issueDate}</td><td>{won(one.totalAmount)}</td>
        <td>{one.status === 'issued' ? t('Issued') : t('Cancelled')}</td>
        <td style={{ display: 'flex', gap: 4 }}>{one.status === 'issued' && <>
          <input aria-label={t('Reason to cancel {number}', { number: one.creditNumber })} value={reasons[one.creditNoteId] ?? ''}
            maxLength={500} style={{ width: 110 }} onChange={(event) => setReasons({ ...reasons, [one.creditNoteId]: event.target.value })} />
          <button type="button" disabled={cancel.isPending || !(reasons[one.creditNoteId] ?? '').trim()}
            onClick={() => cancel.mutate({ creditNoteId: one.creditNoteId, reason: (reasons[one.creditNoteId] ?? '').trim() })}>
            {t('Cancel credit note')}</button>
        </>}</td>
      </tr>)}</tbody>
    </table>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
    <button type="button" style={{ justifySelf: 'start' }} onClick={onClose}>{t('Close')}</button>
  </section>
}
