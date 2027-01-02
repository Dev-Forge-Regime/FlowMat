import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useCashForecastQuery, type CashFlowDto } from '../../../entities/billing/api/useCashForecast'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { won } from '../model/billingModel'
import { cashWeeks, firstShort, hasPlans, netOf, typedBalance } from '../model/cashForecastModel'
import './billing.css'

function Amounts({ flow, estimates, plans }: { flow: CashFlowDto; estimates: boolean; plans: boolean }) {
  return <>
    <td className="num">{won(flow.invoicedIn)}</td>{estimates && <td className="num">{won(flow.estimatedIn)}</td>}
    <td className="num">{won(flow.invoicedOut)}</td>{estimates && <td className="num">{won(flow.estimatedOut)}</td>}
    {plans && <td className="num">{won(flow.plannedOut ?? 0)}</td>}
  </>
}

/**
 * Money expected in and out by week (docs/architecture/adr/ADR-112-cash-forecast.md). The bank balance is typed here and kept
 * nowhere; with it, each week shows what would be left.
 */
export function CashForecastRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [weeks, setWeeks] = useState(8)
  const [typed, setTyped] = useState('')
  const [estimates, setEstimates] = useState(true)
  const query = useCashForecastQuery(projectId, weeks)
  const forecast = query.data
  const opening = typedBalance(typed)
  const rows = forecast ? cashWeeks(forecast, opening, estimates) : []
  const short = firstShort(rows)
  const plans = Boolean(forecast && hasPlans(forecast))
  const apart = forecast ? [
    { label: t('Past due'), flow: forecast.overdue },
    { label: t('After these weeks'), flow: forecast.later },
    ...(estimates ? [{ label: t('No date'), flow: forecast.undated }] : []),
  ] : []

  return <div className="billing-route app-page">
    <Link to={`/projects/${encodeURIComponent(projectId)}/overview`} className="ui-back-link">{t('Overview')}</Link>
    <h1>{t('Cash forecast')}</h1>
    <p className="inspector-hint">{t('Invoices count on their due date. Estimates are what is ordered, shipped or received and not invoiced yet, with 10% tax, due after each partner\'s payment terms.')}</p>
    <form className="ui-flex-row" aria-label={t('Forecast choices')} onSubmit={(event) => event.preventDefault()}>
      <label>{t('Bank balance today')}<input inputMode="numeric" value={typed} onChange={(event) => setTyped(event.target.value)} /></label>
      <label>{t('Weeks')}<select value={weeks} onChange={(event) => setWeeks(Number(event.target.value))}>
        {[4, 8, 13, 26].map((one) => <option key={one} value={one}>{one}</option>)}
      </select></label>
      <label><input type="checkbox" checked={estimates} onChange={(event) => setEstimates(event.target.checked)} /> {t('With estimates')}</label>
    </form>
    {typed.trim() !== '' && opening === null && <p role="alert">{t('Enter the balance in whole won.')}</p>}
    {query.isPending && <p>{t('Loading...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {short && <p role="status">{t('Short by {amount} in the week of {date}.', { amount: won(-(short.balance ?? 0)), date: short.from })}</p>}
    {forecast && <>
      <div className="ui-scroll-x" role="group" aria-label={t('Cash forecast')} tabIndex={0}><table aria-label={t('Cash forecast')}>
        <thead><tr><th>{t('Week')}</th><th className="num">{t('In, invoiced')}</th>{estimates && <th className="num">{t('In, estimated')}</th>}
          <th className="num">{t('Out, invoiced')}</th>{estimates && <th className="num">{t('Out, estimated')}</th>}{plans && <th className="num">{t('Out, monthly expenses')}</th>}
          <th className="num">{t('Net')}</th>{opening !== null && <th className="num">{t('Balance')}</th>}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.from}>
          <td className="ui-nowrap-text">{row.from} ~ {row.to}</td><Amounts flow={row.flow} estimates={estimates} plans={plans} />
          <td className="num">{won(row.net)}</td>{opening !== null && <td className="num">{won(row.balance)}</td>}
        </tr>)}</tbody>
      </table></div>
      <h2>{t('Not in the weeks')}</h2>
      <p className="inspector-hint">{t('The day is not known or is further away, so the balance leaves these out.')}</p>
      <div className="ui-scroll-x" role="group" aria-label={t('Not in the weeks')} tabIndex={0}><table aria-label={t('Not in the weeks')}>
        <thead><tr><th>{t('When')}</th><th className="num">{t('In, invoiced')}</th>{estimates && <th className="num">{t('In, estimated')}</th>}
          <th className="num">{t('Out, invoiced')}</th>{estimates && <th className="num">{t('Out, estimated')}</th>}{plans && <th className="num">{t('Out, monthly expenses')}</th>}<th className="num">{t('Net')}</th></tr></thead>
        <tbody>{apart.map((one) => <tr key={one.label}>
          <td>{one.label}</td><Amounts flow={one.flow} estimates={estimates} plans={plans} /><td className="num">{won(netOf(one.flow, estimates))}</td>
        </tr>)}</tbody>
      </table></div>
      {forecast.plansLeftOut && <p className="inspector-hint">{t('Monthly expenses are not in the figures; only editors of the project see them.')}</p>}
      {forecast.unappliedIn > 0 && <p className="inspector-hint">{t('{amount} received is on no invoice yet; it will lower what comes in.', { amount: won(forecast.unappliedIn) })}</p>}
      {forecast.unappliedOut > 0 && <p className="inspector-hint">{t('{amount} paid is on no invoice yet; it will lower what goes out.', { amount: won(forecast.unappliedOut) })}</p>}
      {estimates && forecast.unpricedLines > 0 && <p className="inspector-hint">{t('{count} lines have no price and are not in the amount.', { count: forecast.unpricedLines })}</p>}
    </>}
  </div>
}
