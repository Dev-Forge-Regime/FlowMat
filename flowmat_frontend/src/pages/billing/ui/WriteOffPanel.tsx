import { useRef, useState } from 'react'
import type { SalesInvoiceDto } from '../../../entities/billing/api/useBilling'
import { useWriteOffMutations, useWriteOffsQuery } from '../../../entities/billing/api/useWriteOffs'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { ClosedCancelNote, ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { inClosedMonth } from '../model/periodCloseModel'

function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `write-off-${Date.now()}-${Math.random()}`
}

/** 원 단위, 0보다 크고 남은 받을 돈까지; 비우면 null(남은 것 전부). 틀리면 undefined. */
export function typedWriteOff(text: string, balance: number): number | null | undefined {
  const plain = text.replace(/,/g, '').trim()
  if (!plain) return null
  if (!/^\d{1,16}$/.test(plain)) return undefined
  const won = Number(plain)
  return won > 0 && won <= balance ? won : undefined
}

/**
 * 받지 못할 돈을 전표에서 떼어 낸다(docs/architecture/adr/ADR-075-bad-debt.md): 남은 받을 돈까지, 이유와 함께. 아래에 이 전표의
 * 대손과 취소가 있다.
 */
export function WriteOffPanel({ projectId, invoice, onClose }: { projectId: string; invoice: SalesInvoiceDto; onClose: () => void }) {
  const list = useWriteOffsQuery(projectId, true)
  const { writeOff, cancel } = useWriteOffMutations(projectId)
  const [amount, setAmount] = useState('')
  const [writtenOffOn, setWrittenOffOn] = useState(() => localToday(new Date()))
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const requestId = useRef(newRequestId())
  const closed = useClosedThrough()
  const mine = (list.data ?? []).filter((one) => one.invoiceId === invoice.invoiceId)
  const shown = problem ?? (writeOff.isError ? errorMessage(writeOff.error) : cancel.isError ? errorMessage(cancel.error) : null)

  function submit() {
    const value = typedWriteOff(amount, invoice.balance)
    if (value === undefined) return setProblem(t('Write off whole won, more than 0 and at most {balance}.', { balance: won(invoice.balance) }))
    if (!reason.trim()) return setProblem(t('Say why the money will not be received.'))
    setProblem(null)
    writeOff.mutate({ invoiceId: invoice.invoiceId, writtenOffOn, amount: value, reason: reason.trim(), requestId: requestId.current }, {
      onSuccess: () => {
        requestId.current = newRequestId()
        setAmount('')
        setReason('')
      },
    })
  }

  return <section aria-label={t('Write-offs for {number}', { number: invoice.invoiceNumber })} className="ui-stack--snug">
    <h2 className="ui-panel-title">{t('Write-offs for {number}', { number: invoice.invoiceNumber })}</h2>
    <p className="inspector-hint ui-flush">{t('Money that will not be received comes off the invoice as bad debt, up to what is still owed.')}</p>
    {invoice.status === 'issued' && invoice.balance > 0 && <div className="ui-toolbar-end">
      <label>{t('Amount')}<input aria-label={t('Amount to write off')} inputMode="numeric" value={amount} data-width="money"
        placeholder={won(invoice.balance)} onChange={(event) => setAmount(event.target.value)} /></label>
      <label>{t('Written off on')}<input type="date" value={writtenOffOn} onChange={(event) => setWrittenOffOn(event.target.value)} /></label>
      <label className="ui-field--rest">{t('Reason')}<input aria-label={t('Reason to write off')} value={reason} maxLength={500}
        onChange={(event) => setReason(event.target.value)} /></label>
      <button type="button" disabled={writeOff.isPending} onClick={submit}>{t('Write off')}</button>
    </div>}
    <ClosedDateNote closedThrough={closed} date={writtenOffOn} />
    {shown && <p role="alert">{shown}</p>}
    {mine.length > 0 && <table aria-label={t('Write-offs')} data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Written off on')}</th><th>{t('Amount')}</th><th>{t('Reason')}</th><th>{t('Status')}</th><th /></tr></thead>
      <tbody>{mine.map((one) => <tr key={one.writeOffId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td>{one.writeOffNumber}</td><td>{one.writtenOffOn}</td><td>{won(one.amount)}</td><td>{one.reason}</td>
        <td><StatusMark tone={one.status === 'issued' ? 'good' : 'off'}>{one.status === 'issued' ? t('Written off') : t('Cancelled')}</StatusMark></td>
        <td>{one.status === 'issued' && <span className="ui-cluster">
          <input aria-label={t('Reason to cancel {number}', { number: one.writeOffNumber })} value={reasons[one.writeOffId] ?? ''}
            maxLength={500} data-width="reason" disabled={inClosedMonth(closed, one.writtenOffOn)}
            onChange={(event) => setReasons({ ...reasons, [one.writeOffId]: event.target.value })} />
          <button type="button" disabled={inClosedMonth(closed, one.writtenOffOn) || cancel.isPending || !(reasons[one.writeOffId] ?? '').trim()}
            onClick={() => cancel.mutate({ writeOffId: one.writeOffId, reason: (reasons[one.writeOffId] ?? '').trim() })}>
            {t('Cancel write-off')}</button>
          {inClosedMonth(closed, one.writtenOffOn) && <ClosedCancelNote closedThrough={closed!} />}
        </span>}</td>
      </tr>)}</tbody>
    </table>}
    <button type="button" onClick={onClose} data-align="start">{t('Close')}</button>
  </section>
}
