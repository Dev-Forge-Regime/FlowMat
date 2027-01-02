import { useState } from 'react'
import { useSalesMarginsQuery, type MarginBasis } from '../../../entities/sales/api/useSalesMargins'
import { t } from '../../../shared/i18n/t'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { marginRate, marginTotals, monthStart } from '../model/marginModel'

function won(amount: number | null): string {
  return amount === null ? '—' : Math.round(amount).toLocaleString('en-US')
}

function basisText(basis: MarginBasis): string {
  switch (basis) {
    case 'production': return t('From the runs that made it')
    case 'unit_cost': return t('Item price')
    case 'mixed': return t('Runs and item price')
    default: return t('No cost')
  }
}

/**
 * 수주 손익(docs/architecture/adr/ADR-077-sales-margins.md): 기간 안에 보낸 것의 매출과 원가. 만든 LOT는 그 실행의 원가(투입과
 * 인건비), 산 것은 품목 단가다. 인건비가 들어가므로 소유자만 본다; 누를 때만 묻는다.
 */
export function SalesMarginPanel({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)
  const today = localToday(new Date())
  const [from, setFrom] = useState(() => monthStart(today))
  const [to, setTo] = useState(today)
  const query = useSalesMarginsQuery(projectId, from, to, open)
  const rows = query.data ?? []
  const total = marginTotals(rows)
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} data-align="start" data-gap="below-tight">{t('Show margins')}</button>
  }
  return <section aria-label={t('Margins')} className="ui-stack--snug ui-form--spaced ui-scroll-x">
    <h2 className="ui-panel-title">{t('Margins')}</h2>
    <p className="inspector-hint ui-flush">{t('What was shipped earned, before tax: made LOTs cost what their runs used, paid workers and ran equipment for, bought ones the item price and the extra costs of their LOT. Returns come off.')}</p>
    <div className="ui-toolbar-end">
      <label>{t('Shipped from')}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>{t('to')}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <button type="button" onClick={() => setOpen(false)}>{t('Hide margins')}</button>
    </div>
    {query.isPending && <p>{t('Loading margins...')}</p>}
    {query.isError && <p role="alert">{errorStatus(query.error) === 403 ? t('Only the project owner sees margins.') : errorMessage(query.error)}</p>}
    {query.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('Nothing was shipped in this period.')}</p>}
    {rows.length > 0 && <>
      <p role="status" className="ui-flush">{t('Revenue {revenue}, cost {cost}, margin {margin}', { revenue: won(total.revenue),
        cost: won(total.cost), margin: won(total.margin) })}{total.margin === null ? ` · ${t('some cost is unknown')}` : ''}</p>
      <table aria-label={t('Margins by order')} data-width="full" data-align="left">
        <thead><tr><th>{t('Number')}</th><th>{t('Customer')}</th><th>{t('Item')}</th><th>{t('Quantity')}</th><th>{t('Revenue')}</th>
          <th>{t('Cost')}</th><th>{t('Margin')}</th><th>{t('Cost from')}</th></tr></thead>
        <tbody>{rows.flatMap((order) => order.lines.map((line, index) => <tr key={line.orderLineId}>
          <td>{index === 0 ? order.orderNumber : ''}</td><td>{index === 0 ? order.partnerName : ''}</td>
          <td>{line.itemName}</td><td>{line.quantity}</td><td>{won(line.revenue)}</td>
          <td>{line.costComplete ? won(line.cost) : `${won(line.cost)}+?`}</td>
          <td>{line.costComplete ? `${won(line.revenue - line.cost)} (${marginRate(line.revenue, line.revenue - line.cost) ?? '—'}%)` : '—'}</td>
          <td>{basisText(line.basis)}
            {line.unknownCostLots?.length ? <div className="ui-warning ui-caption">{t('No cost for LOT {lots}', { lots: line.unknownCostLots.join(', ') })}</div> : null}
            {line.extraCost ? <div className="ui-caption">{t('{amount} of freight, duty and the like included', { amount: won(line.extraCost) })}</div> : null}
            {line.extraCostLeftOut ? <div className="ui-warning ui-caption">{t('Extra costs of stock without a LOT are not included')}</div> : null}</td>
        </tr>))}</tbody>
      </table>
    </>}
  </section>
}
