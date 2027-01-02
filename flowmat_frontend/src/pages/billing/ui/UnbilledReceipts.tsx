import { useEffect, useRef, useState } from 'react'
import { fetchUnbilledExport, useClosedReceiptsQuery, useReceiptClosing, useUnbilledReceiptsQuery, type PurchaseCandidateDto } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { dateLocale } from '../../../shared/lib/dateLocale'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { DateInput } from '../../../shared/ui/DateInput'
import { localToday } from '../../../shared/lib/localDate'
import { EmptyState, LoadingState } from '../../../shared/ui/States'
import { won } from '../model/billingModel'
import { receiptText } from '../model/receiptText'
import { newRequestId } from './PaymentParts'

/**
 * Goods received that no supplier invoice covers yet, by supplier (docs/architecture/adr/ADR-101-unbilled-receipts.md). Shown
 * apart from what is owed: none of it is in a balance.
 */
export function UnbilledReceipts({ projectId }: { projectId: string }) {
  /** Empty is now; a day shows what was waiting at the end of it, to read and not to change. */
  const [asOf, setAsOf] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const query = useUnbilledReceiptsQuery(projectId, true, asOf)
  const rows = query.data ?? []
  async function download() {
    setFailure(null)
    setBusy(true)
    try {
      const csv = await fetchUnbilledExport(projectId, asOf)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      link.download = `unbilled-receipts-${asOf || localToday(new Date())}.csv`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch (error) {
      setFailure(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return <section aria-label={t('Received with no invoice')} className="ui-scroller">
    <h2 className="ui-flush">{t('Received with no invoice')}</h2>
    <p className="inspector-hint">{t('Goods that arrived and are on no supplier invoice yet, at the order prices before tax. They are in no balance above.')}</p>
    <div className="ui-toolbar-end">
      <label>{t('As of')}<DateInput label={t('Receipts waiting as of')} value={asOf} max={localToday(new Date())}
        onChange={(day) => { setAsOf(day); setFailure(null) }} /></label>
      {asOf && <button type="button" onClick={() => setAsOf('')}>{t('Show as of now')}</button>}
      <button type="button" disabled={busy} onClick={() => void download()}>{t('Download CSV')}</button>
    </div>
    {asOf && <p className="inspector-hint ui-flush">{t('As it stood at the end of {day}. Close and reopen receipts in the current list.', { day: asOf })}</p>}
    {failure && <p role="alert">{failure}</p>}
    {query.isPending && <LoadingState message={t('Loading...')} />}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && rows.length === 0 && <EmptyState message={t('No receipt is waiting for an invoice.')} />}
    {rows.length > 0 && <table aria-label={t('Receipts with no invoice by supplier')} data-width="full" className="billing-unbilled" data-align="left">
      <thead><tr><th>{t('Supplier')}</th><th className="num">{t('Supply before tax')}</th><th>{t('Oldest arrival')}</th>
        <th>{t('Receipts')}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.partnerId ?? `name ${row.partnerName ?? ''}`}>
        <td>{row.partnerName ?? t('No supplier named')}</td>
        <td className="num">{won(row.supplyAmount)}{row.unpricedCount > 0
          && <div>{t('{count} with no price left out', { count: row.unpricedCount })}</div>}</td>
        <td className="ui-nowrap-text"><span className="billing-unbilled__label">{t('Oldest arrival')} </span>{row.oldestReceivedOn}</td>
        <td><details>
          <summary>{t('{count} receipts', { count: row.receiptCount })}</summary>
          {asOf ? <ul>{row.receipts.map((one) => <li key={one.receiptId}>{receiptText(one)}</li>)}</ul>
            : <SupplierReceipts projectId={projectId} receipts={row.receipts} />}
          {row.receiptCount > row.receipts.length
            && <p className="inspector-hint ui-flush">{t('and {count} more, newer', { count: row.receiptCount - row.receipts.length })}</p>}
        </details></td>
      </tr>)}</tbody>
    </table>}
    {!asOf && <ClosedReceipts projectId={projectId} />}
  </section>
}

const NO_REQUEST: { of: string; ids: string[]; id: string } = { of: '', ids: [], id: '' }

/**
 * One supplier's receipts, each closed by itself or several ticked and closed with one reason (ADR-106 decision 9).
 */
function SupplierReceipts({ projectId, receipts }: { projectId: string; receipts: PurchaseCandidateDto[] }) {
  const { closeMany } = useReceiptClosing(projectId)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [reason, setReason] = useState('')
  const request = useRef(NO_REQUEST)
  // A request is done with once one of its receipts is off the list, whether or not its answer came: the same ones opened
  // again and closed again are a new request, or the server would answer the old one and close nothing.
  useEffect(() => {
    if (request.current.ids.some((id) => !receipts.some((one) => one.receiptId === id))) request.current = NO_REQUEST
  }, [receipts])
  // Only what is still listed counts: a receipt closed or billed meanwhile is not sent.
  const chosen = receipts.filter((one) => ticked.has(one.receiptId)).map((one) => one.receiptId)
  const tick = (ids: string[], on: boolean) => {
    const next = new Set(ticked)
    ids.forEach((id) => on ? next.add(id) : next.delete(id))
    setTicked(next)
  }
  /** The same receipts and reason are the same request, sent again after a lost answer; anything else is a new one. */
  const requestId = () => {
    const of = JSON.stringify([chosen, reason.trim()])
    if (request.current.of !== of) request.current = { of, ids: chosen, id: newRequestId('unbilled-close-many') }
    return request.current.id
  }
  return <>
    {receipts.length > 1 && <label className="ui-check-tight">
      <input type="checkbox" checked={chosen.length === receipts.length}
        onChange={(event) => tick(receipts.map((one) => one.receiptId), event.target.checked)} />
      {t('Choose all {count} shown', { count: receipts.length })}</label>}
    <ul>{receipts.map((one) => <li key={one.receiptId}>
      {receipts.length > 1 && <input type="checkbox" aria-label={t('Choose {name}', { name: `${one.orderNumber} ${one.itemCode} ${one.receivedOn}` })}
        checked={ticked.has(one.receiptId)} onChange={(event) => tick([one.receiptId], event.target.checked)} />}{' '}
      {receiptText(one)} <CloseReceipt projectId={projectId} receiptId={one.receiptId} name={`${one.orderNumber} ${one.itemCode}`} />
    </li>)}</ul>
    {chosen.length > 0 && <span className="ui-cluster billing-close">
      <input aria-label={t('Why no invoice will come for the chosen receipts')} value={reason} maxLength={500}
        placeholder={t('Reason')} onChange={(event) => setReason(event.target.value)} />
      <button type="button" data-act="tiny" disabled={closeMany.isPending || !reason.trim()}
        onClick={() => closeMany.mutate({ receiptIds: chosen, reason: reason.trim(), requestId: requestId() },
          { onSuccess: () => { request.current = NO_REQUEST; setTicked(new Set()); setReason('') } })}>
        {t('Close the {count} chosen', { count: chosen.length })}</button>
    </span>}
    {closeMany.isError && <p role="alert">{errorMessage(closeMany.error)}</p>}
  </>
}

/** Says no invoice will come for one receipt, with why; it can be opened again below. */
function CloseReceipt({ projectId, receiptId, name }: { projectId: string; receiptId: string; name: string }) {
  const { close } = useReceiptClosing(projectId)
  const [reason, setReason] = useState<string | null>(null)
  const requestId = useRef(newRequestId('unbilled-close'))
  if (reason === null) {
    return <button type="button" data-act="tiny" aria-label={t('No invoice will come: {name}', { name })} onClick={() => setReason('')}>
      {t('No invoice will come')}</button>
  }
  return <span className="ui-cluster billing-close">
    <input aria-label={t('Why no invoice will come for {name}', { name })} value={reason} maxLength={500} placeholder={t('Reason')}
      onChange={(event) => setReason(event.target.value)} />
    <button type="button" data-act="tiny" disabled={close.isPending || !reason.trim()}
      onClick={() => close.mutate({ receiptId, reason: reason.trim(), requestId: requestId.current })}>{t('Close this receipt')}</button>
    <button type="button" data-act="tiny" onClick={() => setReason(null)}>{t('Never mind')}</button>
    {close.isError && <span role="alert">{errorMessage(close.error)}</span>}
  </span>
}

/** The receipts closed by a person, asked for only when looked at. */
function ClosedReceipts({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)
  const query = useClosedReceiptsQuery(projectId, open)
  const { reopen } = useReceiptClosing(projectId)
  const rows = query.data?.pages.flatMap((page) => page.rows) ?? []
  const requestIds = useRef<Record<string, string>>({})
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="ui-click">{t('Closed receipts')}</summary>
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {reopen.isError && <p role="alert">{errorMessage(reopen.error)}</p>}
    {query.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('No receipt is closed.')}</p>}
    <ul aria-label={t('Closed receipts')}>{rows.map((one) => <li key={one.receipt.receiptId}>
      {one.supplierName ?? t('No supplier named')} · {receiptText(one.receipt)} · {one.reason} · {one.closedBy} · {new Date(one.closedAt).toLocaleString(dateLocale())}{' '}
      <button type="button" data-act="tiny" disabled={reopen.isPending}
        aria-label={t('Open again: {name}', { name: `${one.receipt.orderNumber} ${one.receipt.itemCode}` })}
        onClick={() => {
          const id = one.receipt.receiptId
          // Of this closing: closed again after a lost answer, its reopening is a new request.
          const of = `${id} ${one.closedAt}`
          requestIds.current[of] ??= newRequestId('unbilled-reopen')
          reopen.mutate({ receiptId: id, requestId: requestIds.current[of] },
            { onSuccess: () => { delete requestIds.current[of] } })
        }}>{t('Open again')}</button>
    </li>)}</ul>
    {query.hasNextPage && <button type="button" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
      {t('Show more')}</button>}
  </details>
}
