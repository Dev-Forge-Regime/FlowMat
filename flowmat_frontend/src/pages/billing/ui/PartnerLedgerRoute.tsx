import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useBillingProfileQuery } from '../../../entities/billing/api/useBilling'
import { useUnbilledReceiptsQuery } from '../../../entities/billing/api/usePurchases'
import { usePartnerLedgerQuery, type LedgerSide, type PartnerLedgerDto } from '../../../entities/billing/api/usePartnerLedger'
import { usePartnersQuery, type PartnerDto } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { addressParams } from '../../../shared/lib/addressParams'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { DateInput } from '../../../shared/ui/DateInput'
import { won } from '../model/billingModel'
import { balanceText, entryText, ledgerFileName, ledgerStatementCsv, ledgerTotals } from '../model/partnerLedgerModel'
import './billing.css'

/**
 * One partner's account over a period (docs/architecture/adr/ADR-099-partner-ledger.md): on the screen with its choices, on
 * paper as a statement to check balances with. The choices stay in the address, so a reload keeps them.
 */
export function PartnerLedgerRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [params, setParams] = useSearchParams()
  const side: LedgerSide = params.get('side') === 'payable' ? 'payable' : 'receivable'
  const partnerId = params.get('partner') ?? ''
  const today = localToday(new Date())
  const from = params.get('from') ?? `${today.slice(0, 7)}-01`
  const to = params.get('to') ?? today
  const set = (next: Record<string, string>) =>
    setParams({ side, partner: partnerId, from, to, ...Object.fromEntries(addressParams()), ...next }, { replace: true })
  const partners = usePartnersQuery(projectId)
  const all = partners.data ?? []
  const choices = all.filter((one) => (side === 'receivable' ? one.customer : one.supplier) || one.partnerId === partnerId)
  const ledger = usePartnerLedgerQuery(projectId, partnerId, side, from, to)
  const partner = all.find((one) => one.partnerId === partnerId)
  const backwards = Boolean(from && to && to < from)

  function download(shown: PartnerLedgerDto) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([ledgerStatementCsv(shown)], { type: 'text/csv;charset=utf-8' }))
    link.download = ledgerFileName(shown)
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return <div className="billing-route invoice-print partner-ledger">
    <div className="no-print ui-print-bar">
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/${side === 'receivable' ? 'receivables' : 'payables'}`}
        className="ui-back-link">{side === 'receivable' ? t('Back to receivables') : t('Back to payables')}</Link>
      <button type="button" disabled={!ledger.data} onClick={() => window.print()}>{t('Print')}</button>
      <button type="button" disabled={!ledger.data} onClick={() => ledger.data && download(ledger.data)}>{t('Download CSV')}</button>
    </div>
    <form className="no-print ui-flex-row partner-ledger__choices" aria-label={t('Ledger choices')}
      onSubmit={(event) => event.preventDefault()}>
      <label>{t('Ledger of')}<select value={side} onChange={(event) => set({ side: event.target.value, partner: '' })}>
        <option value="receivable">{t('Money owed to us')}</option>
        <option value="payable">{t('Money we owe')}</option>
      </select></label>
      <label>{t('Partner')}<select value={partnerId} onChange={(event) => set({ partner: event.target.value })}>
        <option value="">{t('Choose a partner')}</option>
        {choices.map((one) => <option key={one.partnerId} value={one.partnerId}>
          {one.active ? one.partnerName : `${one.partnerName} (${t('switched off')})`}</option>)}
      </select></label>
      <label>{t('First day')}<DateInput value={from} onChange={(day) => set({ from: day })} /></label>
      <label>{t('Last day')}<DateInput value={to} onChange={(day) => set({ to: day })} /></label>
    </form>
    {backwards && <p role="alert" className="no-print">{t('The last day cannot be before the first.')}</p>}
    {partners.isError && <p role="alert">{errorMessage(partners.error)}</p>}
    {!partnerId && <p className="inspector-hint no-print">{t('Choose a partner to see the ledger.')}</p>}
    {partnerId && !backwards && ledger.isPending && <p>{t('Loading...')}</p>}
    {ledger.isError && <p role="alert">{errorMessage(ledger.error)}</p>}
    {ledger.data && !backwards && <Statement projectId={projectId} ledger={ledger.data} partner={partner} />}
  </div>
}

/** The sheet itself: who, with whom, over what, what happened, and a place to confirm the balance. */
function Statement({ projectId, ledger, partner }: { projectId: string; ledger: PartnerLedgerDto; partner: PartnerDto | undefined }) {
  const company = useBillingProfileQuery(projectId).data
  const { side } = ledger
  const totals = ledgerTotals(ledger.entries)
  const unbilled = useUnbilledReceiptsQuery(projectId, side === 'payable')
  const waiting = unbilled.data?.find((one) => one.partnerId === ledger.partnerId)
  return <>
    <h1>{side === 'receivable' ? t('Partner ledger: money owed to us') : t('Partner ledger: money we owe')}</h1>
    <div className="ui-cols-2 ui-cols-2--roomy">
      <dl aria-label={t('Our company')} className="note-facts">
        <dt>{t('Our company')}</dt><dd>{company?.companyName ?? '—'}</dd>
        <dt>{t('Business number')}</dt><dd>{company?.businessNumber ?? '—'}</dd>
        <dt>{t('Representative')}</dt><dd>{company?.representative ?? '—'}</dd>
        <dt>{t('Address')}</dt><dd>{company?.address ?? '—'}</dd>
      </dl>
      <dl aria-label={t('Partner')} className="note-facts">
        <dt>{t('Partner')}</dt><dd>{ledger.partnerName}</dd>
        <dt>{t('Business number')}</dt><dd>{partner?.businessNumber ?? '—'}</dd>
        <dt>{t('Representative')}</dt><dd>{partner?.representative ?? '—'}</dd>
        <dt>{t('Address')}</dt><dd>{partner?.address ?? '—'}</dd>
      </dl>
    </div>
    <dl aria-label={t('Period and balances')} className="note-facts">
      <dt>{t('Period')}</dt><dd>{`${ledger.from ?? t('the beginning')} – ${ledger.to}`}</dd>
      <dt>{t('Balance brought forward')}</dt><dd>{balanceText(ledger.openingBalance, side)}</dd>
      <dt>{t('Closing balance on {date}', { date: ledger.to })}</dt><dd><strong>{balanceText(ledger.closingBalance, side)}</strong></dd>
    </dl>
    <div className="ui-scroller" role="group" aria-label={t('Ledger entries')} tabIndex={0}>
      <table aria-label={t('Ledger entries')} data-width="full" data-align="left">
        <thead><tr><th>{t('Date')}</th><th>{t('Entry')}</th><th>{t('Number')}</th><th>{t('Related number')}</th>
          <th className="num">{t('Increase')}</th><th className="num">{t('Decrease')}</th><th className="num">{t('Balance')}</th></tr></thead>
        <tbody>
          <tr className="ledger-sum"><td /><td colSpan={5}>{t('Balance brought forward')}</td><td className="num">{balanceText(ledger.openingBalance, side)}</td></tr>
          {ledger.entries.map((one, at) => <tr key={at}
            className={one.cancellation || one.cancelled ? 'ledger-entry is-off' : 'ledger-entry'}>
            <td className="ui-nowrap-text">{one.date}</td><td>{entryText(one)}</td><td className="ui-nowrap-text">{one.number}</td>
            <td>{one.relatedNumber ?? ''}</td><td className="num">{one.increase ? won(one.increase) : ''}</td>
            <td className="num">{one.decrease ? won(one.decrease) : ''}</td><td className="num">{balanceText(one.balance, side)}</td>
          </tr>)}
        </tbody>
        <tfoot>
          <tr className="ledger-totals"><td /><th colSpan={3}>{t('Total')}</th><th className="num">{won(totals.increase)}</th>
            <th className="num">{won(totals.decrease)}</th><td /></tr>
          <tr className="ledger-sum"><td /><th colSpan={5}>{t('Closing balance on {date}', { date: ledger.to })}</th>
            <th className="num">{balanceText(ledger.closingBalance, side)}</th></tr>
        </tfoot>
      </table>
    </div>
    {ledger.entries.length === 0 && <p className="inspector-hint">{t('Nothing happened in this period.')}</p>}

    <section aria-label={t('As of now')} className="no-print">
      <h2>{t('As of now')}</h2>
      <p className="inspector-hint">{t('These are today\'s figures over every entry, whatever period is chosen above.')}</p>
      <dl className="note-facts">
        <dt>{t('Balance now')}</dt><dd>{balanceText(ledger.current.balance, side)}</dd>
        <dt>{t('Left on invoices now')}</dt><dd>{won(ledger.current.invoiceBalance)}</dd>
        <dt>{t('Money on no invoice now')}</dt><dd>{won(ledger.current.unapplied)}</dd>
        {side === 'payable' && <><dt>{t('Unused return credits now (in no balance)')}</dt>
          <dd>{won(ledger.current.unusedReturnCredit)}</dd></>}
        {side === 'payable' && unbilled.data && <><dt>{t('Received with no invoice now (in no balance)')}</dt>
          <dd>{won(waiting?.supplyAmount ?? 0)}{waiting && waiting.unpricedCount > 0
            ? ` · ${t('{count} with no price left out', { count: waiting.unpricedCount })}` : ''}</dd></>}
      </dl>
    </section>

    <section aria-label={t('Balance confirmation')} className="partner-ledger__confirm">
      <p>{t('We confirm the closing balance of {balance} on {date}.', { balance: balanceText(ledger.closingBalance, side), date: ledger.to })}</p>
      <dl className="note-facts">
        <dt>{t('Agrees / differs by')}</dt><dd />
        <dt>{t('Confirmed by')}</dt><dd />
        <dt>{t('Date and signature')}</dt><dd />
      </dl>
    </section>
  </>
}
