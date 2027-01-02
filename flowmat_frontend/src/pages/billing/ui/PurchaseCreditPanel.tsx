import { useRef, useState } from 'react'
import { usePurchaseCreditLinesQuery, usePurchaseCreditMutations, usePurchaseCreditNotesQuery, usePurchaseCreditPreviewQuery,
  type PurchaseCreditNoteInput } from '../../../entities/billing/api/usePurchaseCredits'
import { useSupplierCreditsQuery, type PurchaseInvoiceDto } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { won } from '../model/billingModel'
import { inClosedMonth } from '../model/periodCloseModel'
import { creditEntry, creditUses, namingTheBox, typedWon } from '../model/purchaseCreditModel'
import { ClosedCancelNote, ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { newRequestId } from './PaymentParts'

/**
 * A supplier's credit note off one purchase invoice (docs/architecture/adr/ADR-107-purchase-credit-notes.md): a supply amount per
 * line up to what it has left, the return credits it takes up, and the payments that come off when more is taken than is still
 * owed. The server works out the tax and the plan. Below, the invoice's credit notes, each with a way to cancel it.
 */
export function PurchaseCreditPanel({ projectId, invoice, onClose }: { projectId: string; invoice: PurchaseInvoiceDto; onClose: () => void }) {
  const lines = usePurchaseCreditLinesQuery(projectId, invoice.invoiceId)
  const notes = usePurchaseCreditNotesQuery(projectId, invoice.invoiceId)
  const credits = (useSupplierCreditsQuery(projectId, invoice.partnerId).data ?? []).filter((one) => one.leftAmount > 0)
  const { record, cancel } = usePurchaseCreditMutations(projectId)
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [issueDate, setIssueDate] = useState(() => localToday(new Date()))
  const [reason, setReason] = useState('')
  const [number, setNumber] = useState('')
  const [supplierTotal, setSupplierTotal] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [free, setFree] = useState(false)
  const [separate, setSeparate] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const request = useRef({ of: '', id: '' })
  const closed = useClosedThrough()
  const rows = lines.data ?? []
  const entry = creditEntry(rows, typed)
  const preview = usePurchaseCreditPreviewQuery(projectId, invoice.invoiceId, entry.lines)
  const plan = entry.lines.length > 0 ? preview.data ?? null : null
  const uses = creditUses(credits, chosen, plan?.totalAmount ?? 0)
  // The server says so when a return credit and this note may be for the same return; the person then says they are not.
  const asked = record.isError && String((record.error as { message?: unknown }).message).includes('confirmSeparate')
  const shown = problem ?? (record.isError ? namingTheBox(errorMessage(record.error)) : null)

  function submit() {
    if (entry.invalid) {
      return setProblem(t('Line {line}: whole won, more than 0 and at most {left}.',
        { line: entry.invalid.lineNo, left: won(entry.invalid.leftAmount) }))
    }
    if (entry.lines.length === 0 || !plan) return setProblem(t('Enter the amount to take off a line.'))
    if (!reason.trim()) return setProblem(t('Say why the purchase invoice is reduced.'))
    const total = typedWon(supplierTotal, Number.MAX_SAFE_INTEGER)
    if (total === undefined) return setProblem(t("The supplier's total is whole won."))
    setProblem(null)
    const input: PurchaseCreditNoteInput = { invoiceId: invoice.invoiceId, issueDate, reason: reason.trim(),
      supplierCreditNumber: number.trim() || null, supplierTotal: total, lines: entry.lines, credits: uses,
      releases: plan.releases.map((one) => ({ paymentId: one.paymentId, amount: one.amount })),
      freeReceipts: free && plan.wholeInvoice, confirmSeparate: separate }
    // The same note sent again after a lost answer is the same request; anything else is a new one.
    const of = JSON.stringify(input)
    if (request.current.of !== of) request.current = { of, id: newRequestId('purchase-credit') }
    record.mutate({ ...input, requestId: request.current.id }, { onSuccess: () => {
      request.current = { of: '', id: '' }
      setTyped({})
      setReason('')
      setNumber('')
      setSupplierTotal('')
      setChosen([])
      setFree(false)
      setSeparate(false)
    } })
  }

  const name = t('Credit notes for {number}', { number: invoice.invoiceNumber })
  return <section aria-label={name} className="ui-stack--snug billing-panel">
    <h2 className="ui-panel-title">{name}</h2>
    <p className="inspector-hint ui-flush">{t('What the supplier takes back: a return, a lower price or a wrong amount, up to what each line has left.')}</p>
    {lines.isError && <p role="alert">{errorMessage(lines.error)}</p>}
    {rows.some((row) => row.leftAmount > 0) && <fieldset aria-label={t('Lines to reduce')} className="ui-stack--close">
      <legend>{t('Lines to reduce')}</legend>
      {rows.map((row) => <label key={row.lineId} className="ui-choice">
        <span>{`${row.orderNumber} · ${row.itemCode} · ${t('{left} left of {total}', { left: won(row.leftAmount), total: won(row.supplyAmount) })}`}</span>
        <input aria-label={t('Amount off line {line}', { line: row.lineNo })} inputMode="numeric" data-width="money" maxLength={22}
          disabled={row.leftAmount <= 0} value={typed[row.lineId] ?? ''}
          onChange={(event) => setTyped({ ...typed, [row.lineId]: event.target.value })} />
      </label>)}
      <div className="ui-flex-row">
        <label>{t('Issue date')}<input type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} /></label>
        <label>{t("Supplier's document number")}<input value={number} maxLength={50} onChange={(event) => setNumber(event.target.value)} /></label>
        <label>{t("Supplier's total")}<input inputMode="numeric" value={supplierTotal} maxLength={22}
          onChange={(event) => setSupplierTotal(event.target.value)} /></label>
        <label className="ui-field--rest">{t('Reason')}<input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
      </div>
      <ClosedDateNote closedThrough={closed} date={issueDate} />
      {plan && <p aria-label={t('Credit amounts')} className="ui-flush">
        {t('Supply {supply} · Tax {tax} · Total {total}', { supply: won(plan.supplyAmount), tax: won(plan.taxAmount), total: won(plan.totalAmount) })}</p>}
      {preview.isError && entry.lines.length > 0 && <p role="alert">{errorMessage(preview.error)}</p>}
      {credits.length > 0 && <fieldset aria-label={t('Return credits this takes up')} className="ui-stack--close">
        <legend>{t('Return credits this takes up')}</legend>
        {credits.map((one) => <label key={one.returnId} className="ui-choice">
          <input type="checkbox" checked={chosen.includes(one.returnId)}
            onChange={(event) => setChosen(event.target.checked ? [...chosen, one.returnId] : chosen.filter((id) => id !== one.returnId))} />
          {`${one.orderNumber}${one.creditNote ? ` · ${one.creditNote}` : ''} · ${t('{amount} left', { amount: won(one.leftAmount) })}${
            uses.some((use) => use.returnId === one.returnId) ? ` · ${t('uses {amount}', { amount: won(uses.find((use) => use.returnId === one.returnId)!.amount) })}` : ''}`}
        </label>)}
      </fieldset>}
      {plan && plan.shortfall > 0 && <div aria-label={t('Supplier payments to release')} role="group" className="ui-stack--close">
        <p className="ui-flush">{t('{shortfall} more than is still owed. These supplier payments come off the invoice first:',
          { shortfall: won(plan.shortfall) })}</p>
        <ul className="ui-flush">
          {plan.releases.map((one) => <li key={one.paymentId}>{t('{number} of {date}: {amount} of the {on} on this invoice',
            { number: one.paymentNumber, date: one.paidOn, amount: won(one.amount), on: won(one.onInvoice) })}</li>)}
        </ul>
        <p className="inspector-hint ui-flush">{t('The money stays on the payment, on no invoice. Record it as money back when the supplier returns it.')}</p>
      </div>}
      {plan?.wholeInvoice && <label className="ui-choice">
        <input type="checkbox" checked={free} onChange={(event) => setFree(event.target.checked)} />
        {t('The invoice was wrong: let its receipts be invoiced again')}</label>}
      {(asked || separate) && <label className="ui-choice">
        <input type="checkbox" checked={separate} onChange={(event) => setSeparate(event.target.checked)} />
        {t('The return credit is for a different return')}</label>}
      {shown && <p role="alert">{shown}</p>}
      <button type="button" data-align="start" disabled={record.isPending || (entry.lines.length > 0 && preview.isFetching)} onClick={submit}>
        {plan && plan.shortfall > 0 ? t('Release payments and record credit note') : t('Record credit note')}</button>
    </fieldset>}
    {record.isSuccess && <p role="status">{t('{number} recorded.', { number: record.data.creditNumber })}</p>}
    {(notes.data ?? []).length > 0 && <table aria-label={t('Supplier credit notes')} data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t("Supplier's number")}</th><th>{t('Issue date')}</th><th className="num">{t('Total')}</th>
        <th>{t('Reason')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{(notes.data ?? []).map((one) => <tr key={one.creditNoteId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td>{one.creditNumber}{one.freesReceipts ? ` · ${t('receipts freed')}` : ''}</td><td>{one.supplierCreditNumber ?? '—'}</td>
        <td>{one.issueDate}</td><td className="num">{won(one.totalAmount)}</td><td>{one.reason}</td>
        <td><StatusMark tone={one.status === 'recorded' ? 'good' : 'off'}>{one.status === 'recorded' ? t('Recorded') : t('Cancelled')}</StatusMark></td>
        <td>{one.status === 'recorded' && <span className="ui-cluster">
          {inClosedMonth(closed, one.issueDate) ? <ClosedCancelNote closedThrough={closed!} /> : <>
            <input aria-label={t('Reason to cancel {number}', { number: one.creditNumber })} value={reasons[one.creditNoteId] ?? ''}
              maxLength={500} data-width="reason" placeholder={t('Reason to cancel')}
              onChange={(event) => setReasons({ ...reasons, [one.creditNoteId]: event.target.value })} />
            <button type="button" disabled={cancel.isPending || !(reasons[one.creditNoteId] ?? '').trim()}
              onClick={() => cancel.mutate({ creditNoteId: one.creditNoteId, reason: (reasons[one.creditNoteId] ?? '').trim() })}>
              {t('Cancel credit note')}</button>
          </>}
        </span>}</td>
      </tr>)}</tbody>
    </table>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
    <button type="button" data-align="start" onClick={onClose}>{t('Close')}</button>
  </section>
}
