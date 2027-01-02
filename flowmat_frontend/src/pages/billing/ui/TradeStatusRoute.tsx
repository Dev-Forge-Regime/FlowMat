import { Fragment, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  useTradeDocumentsQuery, useTradeStatusQuery, type TradeBeside, type TradeBy, type TradePeriod, type TradeRowDto, type TradeSide, type TradeStatusDto,
} from '../../../entities/billing/api/useTradeStatus'
import { t } from '../../../shared/i18n/t'
import { addressParams } from '../../../shared/lib/addressParams'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { localToday } from '../../../shared/lib/localDate'
import { DateInput } from '../../../shared/ui/DateInput'
import { won } from '../model/billingModel'
import { changeText, rowKey, tradeStatusCsv } from '../model/tradeStatusModel'
import './billing.css'

/**
 * What was sold and bought in a period, by partner and item, beside an earlier one (docs/architecture/adr/ADR-121-trade-status.md).
 * The choices stay in the address, so a reload keeps them.
 */
export function TradeStatusRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [params, setParams] = useSearchParams()
  const today = localToday(new Date())
  const side: TradeSide = params.get('side') === 'purchase' ? 'purchase' : 'sales'
  const typedBy = params.get('by')
  const by: TradeBy = typedBy === 'item' || typedBy === 'partner_item' ? typedBy : 'partner'
  const beside: TradeBeside = params.get('beside') === 'year' ? 'year' : 'before'
  const from = params.get('from') ?? `${today.slice(0, 7)}-01`
  const to = params.get('to') ?? today
  const [open, setOpen] = useState<string | null>(null)
  const set = (next: Record<string, string>) => {
    setOpen(null)
    setParams({ side, by, beside, from, to, ...Object.fromEntries(addressParams()), ...next }, { replace: true })
  }
  const backwards = Boolean(from && to && to < from)
  const period: TradePeriod = { side, from, to }
  const query = useTradeStatusQuery(projectId, period, by, beside, Boolean(from && to) && !backwards)
  const status = query.data
  const partner = by !== 'item'
  const item = by !== 'partner'
  const columns = 4 + (partner ? 1 : 0) + (item ? 3 : 0)

  function download(shown: TradeStatusDto) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([tradeStatusCsv(shown, side, by)], { type: 'text/csv;charset=utf-8' }))
    link.download = `${side}-by-${by.replace('_', '-')}-${shown.from}-${shown.to}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return <div className="billing-route app-page">
    <Link to={`/projects/${encodeURIComponent(projectId)}/overview`} className="ui-back-link">{t('Overview')}</Link>
    <h1>{t('Sales and purchases')}</h1>
    <p className="inspector-hint">{t('Supply amounts of issued invoices on their issue date, less credit notes on theirs. Tax is not in them.')}</p>
    <form className="ui-flex-row trade-status__choices" aria-label={t('Status choices')} onSubmit={(event) => event.preventDefault()}>
      <label>{t('Show')}<select value={side} onChange={(event) => set({ side: event.target.value })}>
        <option value="sales">{t('Sales')}</option><option value="purchase">{t('Purchases')}</option></select></label>
      <label>{t('Grouped by')}<select value={by} onChange={(event) => set({ by: event.target.value })}>
        <option value="partner">{side === 'sales' ? t('Customer') : t('Supplier')}</option><option value="item">{t('Item')}</option>
        <option value="partner_item">{side === 'sales' ? t('Customer and item') : t('Supplier and item')}</option></select></label>
      <label>{t('First day')}<DateInput value={from} onChange={(day) => set({ from: day })} /></label>
      <label>{t('Last day')}<DateInput value={to} onChange={(day) => set({ to: day })} /></label>
      <label>{t('Compare with')}<select value={beside} onChange={(event) => set({ beside: event.target.value })}>
        <option value="before">{t('the period before')}</option><option value="year">{t('a year earlier')}</option></select></label>
      <button type="button" disabled={!status} onClick={() => status && download(status)}>{t('Download CSV')}</button>
    </form>
    {backwards && <p role="alert">{t('The last day cannot be before the first.')}</p>}
    {!backwards && query.isPending && from && to && <p>{t('Loading...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {status && !backwards && <>
      <p className="inspector-hint">{t('Compared with {from} ~ {to}.', { from: status.earlierFrom, to: status.earlierTo })}</p>
      <div className="ui-scroll-x"><table aria-label={t('Sales and purchases')} data-width="full" data-align="left">
        <thead><tr>
          {partner && <th>{side === 'sales' ? t('Customer') : t('Supplier')}</th>}
          {item && <><th>{t('Item')}</th><th className="num">{t('Quantity')}</th><th className="num">{t('Earlier quantity')}</th></>}
          <th className="num">{t('Supply amount')}</th><th className="num">{t('Earlier supply amount')}</th><th className="num">{t('Change')}</th><th><span className="sr-only">{t('Row actions')}</span></th>
        </tr></thead>
        <tbody>
          {status.rows.length === 0 && <tr><td colSpan={columns} className="inspector-hint">{t('Nothing was invoiced in either period.')}</td></tr>}
          {status.rows.map((row) => {
            const key = rowKey(row)
            const name = [row.partnerName, row.itemCode].filter(Boolean).join(' · ')
            return <Fragment key={key}>
              <tr>
                {partner && <td>{row.partnerName}</td>}
                {item && <><td>{row.itemCode} · {row.itemName}</td><td className="num">{formatQty(row.quantity ?? 0)} {row.unitCode ?? ''}</td>
                  <td className="num">{formatQty(row.earlierQuantity ?? 0)} {row.unitCode ?? ''}</td></>}
                <td className="num">{won(row.supplyAmount)}</td><td className="num">{won(row.earlierSupplyAmount)}</td>
                <td className="num">{changeText(row.supplyAmount, row.earlierSupplyAmount) ?? '—'}</td>
                <td><button type="button" data-tone="link" aria-expanded={open === key} aria-label={t('Documents of {name}', { name })}
                  onClick={() => setOpen(open === key ? null : key)}>{t('Documents')}</button></td>
              </tr>
              {open === key && <tr><td colSpan={columns}><Documents projectId={projectId} period={period} row={row} name={name} /></td></tr>}
            </Fragment>
          })}
        </tbody>
        <tfoot><tr>
          <th colSpan={columns - 4}>{t('Total')}</th>
          <th className="num">{won(status.supplyAmount)}</th><th className="num">{won(status.earlierSupplyAmount)}</th>
          <th className="num">{changeText(status.supplyAmount, status.earlierSupplyAmount) ?? '—'}</th><td />
        </tr></tfoot>
      </table></div>
    </>}
  </div>
}

/** The invoices and credit notes of one row, each leading to where it is worked on. */
function Documents({ projectId, period, row, name }: { projectId: string; period: TradePeriod; row: TradeRowDto; name: string }) {
  const query = useTradeDocumentsQuery(projectId, period, row)
  if (query.isPending) return <p role="status" className="ui-flush">{t('Loading...')}</p>
  if (query.isError) return <p role="alert" className="ui-flush">{errorMessage(query.error)}</p>
  const at = `/projects/${encodeURIComponent(projectId)}/billing${period.side === 'sales' ? '' : '/payables'}`
  return <>
    <table aria-label={t('Documents of {name}', { name })} data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Issue date')}</th>{!row.partnerId && <th>{t('Partner')}</th>}
        {row.itemId && <th className="num">{t('Quantity')}</th>}<th className="num">{t('Supply amount')}</th></tr></thead>
      <tbody>{query.data.documents.map((one) => <tr key={`${one.kind}-${one.number}`}>
        <td className="ui-nowrap-text">{one.kind === 'invoice' ? <Link to={`${at}?q=${encodeURIComponent(one.number)}`}>{one.number}</Link>
          : <>{one.number} · {t('Credit note')}</>}</td>
        <td className="ui-nowrap-text">{one.issueDate}</td>{!row.partnerId && <td>{one.partnerName}</td>}
        {row.itemId && <td className="num">{formatQty(one.quantity ?? 0)}</td>}<td className="num">{won(one.supplyAmount)}</td>
      </tr>)}</tbody>
    </table>
    {query.data.documents.length === 0 && <p className="inspector-hint ui-flush">{t('Nothing in this period; only in the earlier one.')}</p>}
    {query.data.more && <p className="inspector-hint ui-flush">{t('Only the newest are shown.')}</p>}
  </>
}
