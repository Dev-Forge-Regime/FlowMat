import { useRef, useState } from 'react'
import {
  usePeriodCloseMutations, usePeriodClosePreviewQuery, usePeriodCloseQuery, type PeriodCloseDto, type PeriodClosePreviewDto,
} from '../../../entities/billing/api/usePeriodClose'
import { t } from '../../../shared/i18n/t'
import { dateLocale } from '../../../shared/lib/dateLocale'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { askConfirm } from '../../../shared/ui/ask'
import { won } from '../model/billingModel'
import { nextMonth } from '../model/periodCloseModel'
import { newRequestId } from './PaymentParts'

/**
 * Closing months (docs/architecture/adr/ADR-102-month-close.md): which are closed for everyone to see, and for the owner the
 * closing, which shows what the months hold first, and the reopening, which says why.
 */
export function MonthClosePanel({ projectId }: { projectId: string }) {
  const query = usePeriodCloseQuery(projectId)
  const state = query.data
  return <section aria-label={t('Month close')} className="ui-stack--snug">
    <h2 className="ui-flush">{t('Month close')}</h2>
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {state && Array.isArray(state.history) && <Closing projectId={projectId} state={state} />}
  </section>
}

function Closing({ projectId, state }: { projectId: string; state: PeriodCloseDto }) {
  const { close, reopen } = usePeriodCloseMutations(projectId)
  const closed = state.closedThrough
  const open = !closed || state.latestClosable > closed
  const [month, setMonth] = useState(state.latestClosable)
  /** The month being looked at before it is closed. */
  const [looking, setLooking] = useState<string | null>(null)
  const preview = usePeriodClosePreviewQuery(projectId, looking)
  const [stay, setStay] = useState('')
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const closeId = useRef(newRequestId('close'))
  const reopenId = useRef(newRequestId('reopen'))
  const fits = month !== '' && month <= state.latestClosable && (!closed || month > closed)

  function askReopen() {
    if (!closed) return
    if (!reason.trim()) return setProblem(t('Say why the month is reopened.'))
    if (stay && stay >= closed) return setProblem(t('Reopen to a month before the last closed one.'))
    setProblem(null)
    const input = { throughMonth: stay || null, reason: reason.trim(), requestId: reopenId.current }
    void askConfirm({
      message: stay ? t('{from} to {to} will all be open again.', { from: nextMonth(stay), to: closed })
        : t('Every month up to {to} will be open again.', { to: closed }),
      action: t('Reopen'), danger: true,
    }).then((yes) => {
      if (yes) reopen.mutate(input, { onSuccess: () => { reopenId.current = newRequestId('reopen'); setReason(''); setStay('') } })
    })
  }

  return <>
    <p className="ui-flush">{closed ? t('Closed through {month}.', { month: closed }) : t('No month is closed.')}</p>
    <p className="inspector-hint ui-flush">{t('In a closed month no invoice, payment, refund or write-off is recorded or cancelled.')}</p>
    {!state.canManage && <p className="inspector-hint ui-flush">{t('Only the project owner can close or reopen months.')}</p>}
    {state.canManage && open && <div className="ui-toolbar-end">
      <label>{t('Close through')}<input type="month" value={month} max={state.latestClosable} placeholder={state.latestClosable}
        onChange={(event) => { setMonth(event.target.value); setLooking(null) }} /></label>
      <button type="button" disabled={!fits} onClick={() => setLooking(month)}>{t('Review before closing')}</button>
    </div>}
    {state.canManage && month > state.latestClosable
      && <p role="status" className="ui-warning ui-flush">{t('Only a month that has ended can be closed.')}</p>}
    {looking && preview.isError && <p role="alert">{errorMessage(preview.error)}</p>}
    {looking && preview.data && <div role="group" aria-label={t('What closing {month} closes', { month: looking })} className="ui-stack--close">
      <Holds preview={preview.data} />
      <span className="ui-cluster">
        <button type="button" disabled={close.isPending || looking > state.latestClosable} onClick={() =>
          close.mutate({ throughMonth: looking, reason: null, requestId: closeId.current },
            { onSuccess: () => { closeId.current = newRequestId('close'); setLooking(null) } })}>
          {t('Close through {month}', { month: looking })}</button>
        <button type="button" onClick={() => setLooking(null)}>{t('Close')}</button>
      </span>
    </div>}
    {close.isError && <p role="alert">{errorMessage(close.error)}</p>}
    {state.canManage && closed && <div className="ui-toolbar-end">
      <label>{t('Stays closed through (empty opens all)')}<input type="month" value={stay} placeholder={state.latestClosable}
        onChange={(event) => setStay(event.target.value)} /></label>
      <label className="ui-field--rest">{t('Reason')}<input aria-label={t('Reason to reopen')} value={reason} maxLength={500}
        onChange={(event) => setReason(event.target.value)} /></label>
      <button type="button" disabled={reopen.isPending} onClick={askReopen}>{t('Reopen')}</button>
    </div>}
    {(problem || reopen.isError) && <p role="alert">{problem ?? errorMessage(reopen.error)}</p>}
    {state.history.length > 0 && <details>
      <summary className="ui-click">{t('Closing history')}</summary>
      <ul>{state.history.map((one) => <li key={one.actedAt}>
        {new Date(one.actedAt).toLocaleString(dateLocale())} · {one.actedBy} · {one.action === 'close' ? t('Closed through {month}.', { month: one.closedThrough ?? '' })
          : one.closedThrough ? t('Reopened; closed through {month}.', { month: one.closedThrough }) : t('Reopened; no month is closed.')}
        {one.reason ? ` · ${one.reason}` : ''}
      </li>)}</ul>
    </details>}
  </>
}

/** What the months about to close hold; it tells, and stops nothing. */
function Holds({ preview }: { preview: PeriodClosePreviewDto }) {
  const sums = [
    { label: t('Sales invoices'), sum: preview.salesInvoices },
    { label: t('Supplier invoices'), sum: preview.purchaseInvoices },
    { label: t('Money received'), sum: preview.customerPayments },
    { label: t('Money paid'), sum: preview.supplierPayments },
    ...(preview.purchaseCreditNotes ? [{ label: t('Supplier credit notes'), sum: preview.purchaseCreditNotes }] : []),
    ...(preview.companyExpenses ? [{ label: t('Expenses'), sum: preview.companyExpenses }] : []),
  ]
  return <>
    <p className="ui-flush">{preview.fromMonth === preview.throughMonth ? t('{month} closes. It holds:', { month: preview.throughMonth })
      : preview.fromMonth ? t('{from} to {to} closes. It holds:', { from: preview.fromMonth, to: preview.throughMonth })
      : t('Every month up to {to} closes. It holds:', { to: preview.throughMonth })}</p>
    <ul className="ui-flush">
      {sums.map((one) => <li key={one.label}>{one.label}: {t('{count} · {total}', { count: one.sum.count, total: won(one.sum.total) })}</li>)}
      <li>{t('Receipts with no invoice up to then: {count}', { count: preview.unbilledReceipts })}</li>
    </ul>
  </>
}
