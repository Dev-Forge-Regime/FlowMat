import { useEffect, useRef, useState } from 'react'
import { useSupplierCreditsQuery, type SupplierPaymentDto, type SupplierPaymentInput } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import { fullCredits, offsetPayload, type CreditUses } from '../model/offsetModel'
import { namingTheBox } from '../model/purchaseCreditModel'
import { newRequestId } from './PaymentParts'
import { ClosedDateNote, useClosedThrough } from './ClosedMonth'

/**
 * Settles a supplier's invoices with what they credited for returns (docs/architecture/adr/ADR-068-return-credit-offset.md): the
 * supplier's credits with what is left of each, all of it to start; the offset is their sum, on the invoices that fall due first.
 */
export function OffsetForm({ projectId, suppliers, pending, error, recorded, onRecord }: {
  projectId: string; suppliers: { partnerId: string; partnerName: string }[]; pending: boolean; error: unknown
  recorded: SupplierPaymentDto | null; onRecord: (input: SupplierPaymentInput, done: () => void) => void
}) {
  const [partnerId, setPartnerId] = useState('')
  const [paidOn, setPaidOn] = useState(() => localToday(new Date()))
  const [uses, setUses] = useState<CreditUses>({})
  // The credits are read again when the window comes back: what was typed since stays.
  const [edited, setEdited] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const requestId = useRef(newRequestId('offset'))
  const closed = useClosedThrough()
  const query = useSupplierCreditsQuery(projectId, partnerId)
  const credits = query.data ?? []
  const open = credits.filter((one) => one.leftAmount > 0)
  const total = open.reduce((sum, one) => sum + (Number((uses[one.returnId] ?? '').replace(/,/g, '')) || 0), 0)
  const shown = problem ?? (error ? namingTheBox(errorMessage(error)) : null)
  // The server says so when a supplier credit note may be for the same return (ADR-107); the person then says it is not.
  const asked = Boolean(error) && String((error as { message?: unknown }).message).includes('confirmSeparate')
  const [separate, setSeparate] = useState(false)

  useEffect(() => {
    if (query.data && !edited) setUses(fullCredits(query.data))
  }, [query.data, edited])

  return <form aria-label={t('Settle with return credits')} className="ui-stack--snug ui-page--start" onSubmit={(event) => {
    event.preventDefault()
    const payload = offsetPayload(partnerId, paidOn, credits, uses, requestId.current)
    setProblem(payload.error)
    if (payload.input) {
      onRecord(separate ? { ...payload.input, confirmSeparate: true } : payload.input,
        () => { requestId.current = newRequestId('offset'); setSeparate(false); setEdited(false) })
    }
  }}>
    <h2 className="ui-flush">{t('Settle with return credits')}</h2>
    <p className="inspector-hint ui-flush">{t('What a supplier credited for returns settles their invoices without money.')}</p>
    <label>{t('Supplier')}<select value={partnerId} onChange={(event) => { setPartnerId(event.target.value); setEdited(false); setProblem(null) }}>
      <option value="">{t('Choose a supplier')}</option>
      {suppliers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    <label>{t('Settled on')}<input type="date" value={paidOn} onChange={(event) => setPaidOn(event.target.value)} /></label>
    <ClosedDateNote closedThrough={closed} date={paidOn} />
    {partnerId && query.isSuccess && open.length === 0 && <p className="inspector-hint">{t('This supplier has no return credit left to use.')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {open.length > 0 && <fieldset aria-label={t('Credits to use')} className="ui-stack--close">
      <legend>{t('Credits to use')}</legend>
      {open.map((one) => <label key={one.returnId} className="ui-choice">
        <span className="ui-field--rest">{t('{number}{note} · {left} left of {credit}', { number: one.orderNumber,
          note: one.creditNote ? ` · ${one.creditNote}` : '', left: won(one.leftAmount), credit: won(one.creditAmount) })}</span>
        <input aria-label={t('Use of the credit on {number}', { number: one.orderNumber })} inputMode="numeric" data-width="money"
          value={uses[one.returnId] ?? ''} onChange={(event) => { setUses({ ...uses, [one.returnId]: event.target.value }); setEdited(true) }} />
      </label>)}
      <span aria-label={t('Offset total')}>{t('Offset: {amount}', { amount: won(total) })}</span>
    </fieldset>}
    {(asked || separate) && <label className="ui-choice">
      <input type="checkbox" checked={separate} onChange={(event) => setSeparate(event.target.checked)} />
      {t('The return credit is for a different return')}</label>}
    {open.length > 0 && <button type="submit" disabled={pending}>{t('Record the offset')}</button>}
    {recorded && recorded.method === 'offset' && <p role="status">{t('{number} recorded.', { number: recorded.paymentNumber })}</p>}
    {shown && <p role="alert">{shown}</p>}
  </form>
}
