import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useBillingProfileQuery } from '../../../entities/billing/api/useBilling'
import { useCustomerStatementsQuery } from '../../../entities/billing/api/usePartnerLedger'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { addressParams } from '../../../shared/lib/addressParams'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { DateInput } from '../../../shared/ui/DateInput'
import { balanceText } from '../model/partnerLedgerModel'
import { monthBefore, monthDays } from '../model/monthEndModel'
import { StatementSheet } from './StatementSheet'
import './billing.css'

/**
 * Every customer's statement over a period, printed together with each on a page of its own
 * (docs/architecture/adr/ADR-125-month-end-batch.md decision 6). Nothing is sent to anyone.
 */
export function StatementsRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [params, setParams] = useSearchParams()
  const last = monthDays(monthBefore(localToday(new Date())))
  const from = params.get('from') ?? last.from
  const to = params.get('to') ?? last.to
  const set = (next: Record<string, string>) =>
    setParams({ from, to, ...Object.fromEntries(addressParams()), ...next }, { replace: true })
  const query = useCustomerStatementsQuery(projectId, from, to)
  const company = useBillingProfileQuery(projectId).data
  const partners = usePartnersQuery(projectId).data ?? []
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set())
  const all = query.data?.statements ?? []
  const chosen = all.filter((one) => !leftOut.has(one.partnerId))
  const backwards = Boolean(from && to && to < from)

  return <div className="billing-route invoice-print partner-ledger">
    <div className="no-print ui-print-bar">
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/month-end`} className="ui-back-link">{t('Back to month end')}</Link>
      <button type="button" disabled={chosen.length === 0} onClick={() => window.print()}>{t('Print {count} statements', { count: chosen.length })}</button>
    </div>
    <h1 className="no-print">{t('Statements for all customers')}</h1>
    <p className="inspector-hint no-print">{t('Customers with something in the period or a balance before it. Each prints on a page of its own; nothing is sent.')}</p>
    <form className="no-print ui-flex-row partner-ledger__choices" aria-label={t('Statement choices')} onSubmit={(event) => event.preventDefault()}>
      <label>{t('First day')}<DateInput value={from} onChange={(day) => set({ from: day })} /></label>
      <label>{t('Last day')}<DateInput value={to} onChange={(day) => set({ to: day })} /></label>
    </form>
    {backwards && <p role="alert" className="no-print">{t('The last day cannot be before the first.')}</p>}
    {!backwards && from && to && query.isPending && <p>{t('Loading...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.data && !backwards && <>
      <p className="no-print">{t('{count} customers with nothing in the period and no balance are left out.', { count: query.data.nothing })}</p>
      {all.length === 0 ? <p role="status">{t('No customer has a statement for this period.')}</p>
        : <div className="ui-scroll-x no-print" role="group" aria-label={t('Statements to print')} tabIndex={0}><table aria-label={t('Statements to print')} data-width="full" data-align="left">
          <thead><tr><th><input type="checkbox" aria-label={t('All customers')} checked={chosen.length === all.length}
            onChange={(event) => setLeftOut(event.target.checked ? new Set() : new Set(all.map((one) => one.partnerId)))} /></th>
            <th>{t('Customer')}</th><th className="num">{t('Entries')}</th><th className="num">{t('Closing balance')}</th></tr></thead>
          <tbody>{all.map((one) => <tr key={one.partnerId}>
            <td><input type="checkbox" aria-label={t('Print {name}', { name: one.partnerName })} checked={!leftOut.has(one.partnerId)}
              onChange={(event) => {
                const next = new Set(leftOut)
                if (event.target.checked) next.delete(one.partnerId); else next.add(one.partnerId)
                setLeftOut(next)
              }} /></td>
            <td>{one.partnerName}</td><td className="num">{one.entries.length}</td>
            <td className="num">{balanceText(one.closingBalance, 'receivable')}</td>
          </tr>)}</tbody>
        </table></div>}
      {chosen.map((one) => <article key={one.partnerId} className="statement-sheet" aria-label={t('Statement of {name}', { name: one.partnerName })}>
        <StatementSheet ledger={{ ...one, side: 'receivable', from: query.data.from, to: query.data.to }} company={company}
          partner={partners.find((partner) => partner.partnerId === one.partnerId)} heading="h2" />
      </article>)}
    </>}
  </div>
}
