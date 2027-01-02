import type { ReactNode } from 'react'
import type { BillingProfileDto } from '../../../entities/billing/api/useBilling'
import type { PartnerLedgerDto } from '../../../entities/billing/api/usePartnerLedger'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { won } from '../model/billingModel'
import { balanceText, entryText, ledgerTotals } from '../model/partnerLedgerModel'

/**
 * A partner's statement on paper (docs/architecture/adr/ADR-099-partner-ledger.md): who, with whom, over what, what happened, and a
 * place to confirm the balance. Alone on its page, or one of many printed together (ADR-125). `children` go before the place to
 * confirm.
 */
export function StatementSheet({ ledger, company, partner, heading: Heading, children }: {
  ledger: Omit<PartnerLedgerDto, 'current'>
  company: BillingProfileDto | null | undefined
  partner: PartnerDto | undefined
  heading: 'h1' | 'h2'
  children?: ReactNode
}) {
  const { side } = ledger
  const totals = ledgerTotals(ledger.entries)
  return <>
    <Heading>{side === 'receivable' ? t('Partner ledger: money owed to us') : t('Partner ledger: money we owe')}</Heading>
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
    {children}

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
