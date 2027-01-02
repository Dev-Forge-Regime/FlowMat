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
import { balanceText, ledgerFileName, ledgerStatementCsv } from '../model/partnerLedgerModel'
import { StatementSheet } from './StatementSheet'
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

/** The sheet, and beside it on the screen only what the account comes to today. */
function Statement({ projectId, ledger, partner }: { projectId: string; ledger: PartnerLedgerDto; partner: PartnerDto | undefined }) {
  const company = useBillingProfileQuery(projectId).data
  const { side } = ledger
  const unbilled = useUnbilledReceiptsQuery(projectId, side === 'payable')
  const waiting = unbilled.data?.find((one) => one.partnerId === ledger.partnerId)
  return <StatementSheet ledger={ledger} company={company} partner={partner} heading="h1">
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
  </StatementSheet>
}
