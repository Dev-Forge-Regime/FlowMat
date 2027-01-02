import { useRef, useState } from 'react'
import { usePurchaseCreditMutations, useSupplierRefundPages, type SupplierRefundDto, type SupplierRefundInput }
  from '../../../entities/billing/api/usePurchaseCredits'
import { useSupplierPaymentPages } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { won } from '../model/billingModel'
import { methodText } from '../model/paymentModel'
import { inClosedMonth } from '../model/periodCloseModel'
import { typedWon } from '../model/purchaseCreditModel'
import { ClosedCancelNote, ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { newRequestId } from './PaymentParts'

const METHODS: SupplierRefundDto['method'][] = ['bank_transfer', 'cash', 'other']

/**
 * Money a supplier gave back (docs/architecture/adr/ADR-107-purchase-credit-notes.md decision 9): out of what of a payment is on
 * no invoice, with a reason. Below, what was recorded, each with a way to cancel it.
 */
export function SupplierRefundPanel({ projectId }: { projectId: string }) {
  const search = useSearchText()
  const list = useSupplierRefundPages(projectId, search.text)
  const { refund, cancelRefund } = usePurchaseCreditMutations(projectId)
  const payments = useSupplierPaymentPages(projectId, { q: '', open: true })
  const loaded = payments.data?.pages.flatMap((page) => page.items) ?? []
  // An offset moved no money, so none comes back from it.
  const open = loaded.filter((one) => one.method !== 'offset' && one.unapplied > 0)
  const [paymentId, setPaymentId] = useState('')
  const [amount, setAmount] = useState('')
  const [refundedOn, setRefundedOn] = useState(() => localToday(new Date()))
  const [method, setMethod] = useState<SupplierRefundDto['method']>('bank_transfer')
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const request = useRef({ of: '', id: '' })
  const closed = useClosedThrough()
  const chosen = open.find((one) => one.paymentId === paymentId) ?? null
  const refunds = list.data?.pages.flatMap((page) => page.items) ?? []
  const shown = problem ?? (refund.isError ? errorMessage(refund.error) : cancelRefund.isError ? errorMessage(cancelRefund.error) : null)

  function submit() {
    if (!chosen) return setProblem(t('Choose the payment the money came back from.'))
    const value = typedWon(amount, chosen.unapplied)
    if (value === undefined) return setProblem(t('Enter whole won, more than 0 and at most {left}.', { left: won(chosen.unapplied) }))
    if (!reason.trim()) return setProblem(t('Say why the money came back.'))
    setProblem(null)
    const input: SupplierRefundInput = { paymentId: chosen.paymentId, refundedOn, amount: value, method, reason: reason.trim() }
    const of = JSON.stringify(input)
    if (request.current.of !== of) request.current = { of, id: newRequestId('supplier-refund') }
    refund.mutate({ ...input, requestId: request.current.id }, { onSuccess: () => {
      request.current = { of: '', id: '' }
      setPaymentId('')
      setAmount('')
      setReason('')
      // What was just recorded shows, whatever was searched for.
      search.setInput('')
    } })
  }

  return <section aria-label={t('Money back from suppliers')} className="ui-stack--snug ui-scroll-x">
    <h2 className="ui-panel-title">{t('Money back from suppliers')}</h2>
    <p className="inspector-hint ui-flush">{t('When a supplier returns money that is on no invoice, record it here with a reason.')}</p>
    {payments.isError && <p role="alert">{errorMessage(payments.error)}</p>}
    {payments.isSuccess && open.length === 0 && !payments.hasNextPage && <p className="inspector-hint ui-flush">
      {t('No supplier payment has money left on no invoice.')}</p>}
    {open.length > 0 && <div className="ui-toolbar-end">
      <label>{t('Money paid')}<select aria-label={t('Payment the money came back from')} value={paymentId}
        onChange={(event) => setPaymentId(event.target.value)}>
        <option value="">{t('Choose a supplier payment')}</option>
        {open.map((one) => <option key={one.paymentId} value={one.paymentId}>
          {`${one.paymentNumber} · ${one.partnerName} · ${won(one.unapplied)}`}</option>)}
      </select></label>
      <label>{t('Amount')}<input aria-label={t('Amount received back')} inputMode="numeric" value={amount} data-width="money"
        placeholder={chosen ? won(chosen.unapplied) : ''} onChange={(event) => setAmount(event.target.value)} /></label>
      <label>{t('Came back on')}<input type="date" value={refundedOn} onChange={(event) => setRefundedOn(event.target.value)} /></label>
      <label>{t('Method')}<select aria-label={t('How it came back')} value={method}
        onChange={(event) => setMethod(event.target.value as SupplierRefundDto['method'])}>
        {METHODS.map((one) => <option key={one} value={one}>{methodText(one)}</option>)}
      </select></label>
      <label className="ui-field--rest">{t('Reason')}<input aria-label={t('Why the money came back')} value={reason} maxLength={500}
        onChange={(event) => setReason(event.target.value)} /></label>
      <button type="button" disabled={refund.isPending} onClick={submit}>{t('Record money back')}</button>
    </div>}
    {payments.hasNextPage && <MoreRows query={payments} shown={loaded.length} />}
    <ClosedDateNote closedThrough={closed} date={refundedOn} />
    {shown && <p role="alert">{shown}</p>}
    {list.isError && <p role="alert">{errorMessage(list.error)}</p>}
    {(refunds.length > 0 || search.input || search.text) && <SearchBox label={t('Search money back')} placeholder={t('number, supplier or reason')} search={search} />}
    {list.isSuccess && search.text && refunds.length === 0 && <p className="inspector-hint ui-flush">{t('No money back matches.')}</p>}
    {refunds.length > 0 && <table aria-label={t('Money back from suppliers')} data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Money paid')}</th><th>{t('Supplier')}</th><th>{t('Came back on')}</th><th className="num">{t('Amount')}</th>
        <th>{t('Reason')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{refunds.map((one) => <tr key={one.refundId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td>{one.refundNumber}</td><td>{one.paymentNumber}</td><td>{one.partnerName}</td><td>{one.refundedOn}</td><td className="num">{won(one.amount)}</td>
        <td>{one.reason}</td><td><StatusMark tone={one.status === 'recorded' ? 'good' : 'off'}>{one.status === 'recorded' ? t('Recorded') : t('Cancelled')}</StatusMark></td>
        <td>{one.status === 'recorded' && <span className="ui-cluster">
          {inClosedMonth(closed, one.refundedOn) ? <ClosedCancelNote closedThrough={closed!} /> : <>
            <input aria-label={t('Reason to cancel {number}', { number: one.refundNumber })} value={reasons[one.refundId] ?? ''}
              maxLength={500} data-width="reason" placeholder={t('Reason to cancel')}
              onChange={(event) => setReasons({ ...reasons, [one.refundId]: event.target.value })} />
            <button type="button" disabled={cancelRefund.isPending || !(reasons[one.refundId] ?? '').trim()}
              onClick={() => cancelRefund.mutate({ refundId: one.refundId, reason: (reasons[one.refundId] ?? '').trim() })}>
              {t('Cancel money back')}</button>
          </>}
        </span>}</td>
      </tr>)}</tbody>
    </table>}
    <MoreRows query={list} shown={refunds.length} />
  </section>
}
