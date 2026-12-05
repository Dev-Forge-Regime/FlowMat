import { useRef, useState } from 'react'
import type { CustomerPaymentDto } from '../../../entities/billing/api/useBilling'
import { useRefundMutations, useRefundsQuery, type RefundMethod } from '../../../entities/billing/api/useRefunds'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import { methodText } from '../model/paymentModel'
import { newRequestId } from './PaymentParts'

const METHODS: RefundMethod[] = ['bank_transfer', 'cash', 'other']

/** 원 단위, 0보다 크고 그 입금에 남은 돈까지; 비우면 null(남은 것 전부). 틀리면 undefined. */
export function typedRefund(text: string, left: number): number | null | undefined {
  const plain = text.replace(/,/g, '').trim()
  if (!plain) return null
  if (!/^\d{1,16}$/.test(plain)) return undefined
  const value = Number(plain)
  return value > 0 && value <= left ? value : undefined
}

/**
 * 고객 환불(docs/architecture/adr/ADR-076-customer-refunds.md): 기록한 입금 가운데 어느 전표에도 없는 돈을 이유와 함께 돌려준다.
 * 아래에 환불과 취소가 있다.
 */
export function RefundPanel({ projectId, payments }: { projectId: string; payments: CustomerPaymentDto[] }) {
  const list = useRefundsQuery(projectId)
  const { refund, cancel } = useRefundMutations(projectId)
  const open = payments.filter((one) => one.status === 'recorded' && one.unapplied > 0)
  const [paymentId, setPaymentId] = useState('')
  const [amount, setAmount] = useState('')
  const [refundedOn, setRefundedOn] = useState(() => localToday(new Date()))
  const [method, setMethod] = useState<RefundMethod>('bank_transfer')
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const requestId = useRef(newRequestId('refund'))
  const chosen = open.find((one) => one.paymentId === paymentId) ?? null
  const refunds = list.data ?? []
  const shown = problem ?? (refund.isError ? errorMessage(refund.error) : cancel.isError ? errorMessage(cancel.error) : null)

  function submit() {
    if (!chosen) return setProblem(t('Choose the payment to refund.'))
    const value = typedRefund(amount, chosen.unapplied)
    if (value === undefined) return setProblem(t('Refund whole won, more than 0 and at most {left}.', { left: won(chosen.unapplied) }))
    if (!reason.trim()) return setProblem(t('Say why the money goes back.'))
    setProblem(null)
    refund.mutate({ paymentId: chosen.paymentId, refundedOn, amount: value, method, reason: reason.trim(), requestId: requestId.current }, {
      onSuccess: () => {
        requestId.current = newRequestId('refund')
        setPaymentId('')
        setAmount('')
        setReason('')
      },
    })
  }

  return <section aria-label={t('Refunds')} style={{ display: 'grid', gap: 6, minWidth: 0, overflowX: 'auto' }}>
    <h2 style={{ margin: 0, fontSize: 16 }}>{t('Refunds')}</h2>
    <p className="inspector-hint" style={{ margin: 0 }}>{t('Money a customer sent that is on no invoice can go back to them, with a reason.')}</p>
    {open.length === 0
      ? <p className="inspector-hint" style={{ margin: 0 }}>{t('No payment has money left on no invoice.')}</p>
      : <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
        <label>{t('Payment')}<select aria-label={t('Payment to refund')} value={paymentId} onChange={(event) => setPaymentId(event.target.value)}>
          <option value="">{t('Choose a payment')}</option>
          {open.map((one) => <option key={one.paymentId} value={one.paymentId}>
            {`${one.paymentNumber} · ${one.partnerName} · ${won(one.unapplied)}`}</option>)}
        </select></label>
        <label>{t('Amount')}<input aria-label={t('Amount to refund')} inputMode="numeric" value={amount} style={{ width: 110 }}
          placeholder={chosen ? won(chosen.unapplied) : ''} onChange={(event) => setAmount(event.target.value)} /></label>
        <label>{t('Refunded on')}<input type="date" value={refundedOn} onChange={(event) => setRefundedOn(event.target.value)} /></label>
        <label>{t('Method')}<select aria-label={t('Refund method')} value={method} onChange={(event) => setMethod(event.target.value as RefundMethod)}>
          {METHODS.map((one) => <option key={one} value={one}>{methodText(one)}</option>)}
        </select></label>
        <label style={{ flex: 1 }}>{t('Reason')}<input aria-label={t('Reason to refund')} value={reason} maxLength={500}
          onChange={(event) => setReason(event.target.value)} /></label>
        <button type="button" disabled={refund.isPending} onClick={submit}>{t('Refund')}</button>
      </div>}
    {shown && <p role="alert">{shown}</p>}
    {refunds.length > 0 && <table aria-label={t('Refunds')} style={{ width: '100%', textAlign: 'left' }}>
      <thead><tr><th>{t('Number')}</th><th>{t('Payment')}</th><th>{t('Customer')}</th><th>{t('Refunded on')}</th><th>{t('Amount')}</th>
        <th>{t('Reason')}</th><th>{t('Status')}</th><th /></tr></thead>
      <tbody>{refunds.map((one) => <tr key={one.refundId} style={{ color: one.status === 'cancelled' ? '#6b7280' : undefined }}>
        <td>{one.refundNumber}</td><td>{one.paymentNumber}</td><td>{one.partnerName}</td><td>{one.refundedOn}</td><td>{won(one.amount)}</td>
        <td>{one.reason}</td><td>{one.status === 'issued' ? t('Refunded') : t('Cancelled')}</td>
        <td>{one.status === 'issued' && <span style={{ display: 'flex', gap: 4 }}>
          <input aria-label={t('Reason to cancel {number}', { number: one.refundNumber })} value={reasons[one.refundId] ?? ''}
            maxLength={500} style={{ width: 110 }} onChange={(event) => setReasons({ ...reasons, [one.refundId]: event.target.value })} />
          <button type="button" disabled={cancel.isPending || !(reasons[one.refundId] ?? '').trim()}
            onClick={() => cancel.mutate({ refundId: one.refundId, reason: (reasons[one.refundId] ?? '').trim() })}>
            {t('Cancel refund')}</button>
        </span>}</td>
      </tr>)}</tbody>
    </table>}
  </section>
}
