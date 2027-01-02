import { useState } from 'react'
import { useProjectedStockQueries, type ProjectedStockDto, type StockMoveDto } from '../../../entities/sales/api/useProjectedStock'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { askedOf, wholeShipDate } from '../model/shipDateModel'
import type { SalesLineForm } from '../model/salesOrderModel'

/**
 * The first day a quote's quantities can leave, from stock, purchases on their way, orders already confirmed
 * and what open work orders use (docs/architecture/adr/ADR-114-projected-stock.md). The answer goes away when the lines change.
 */
export function ShipDatesPanel({ projectId, lines, onDueDate }: {
  projectId: string; lines: SalesLineForm[]; onDueDate: (day: string) => void
}) {
  const [askedKey, setAskedKey] = useState('')
  const wanted = askedOf(lines)
  const key = JSON.stringify(wanted)
  const shown = wanted.length > 0 && askedKey === key
  const queries = useProjectedStockQueries(projectId, shown ? wanted : [])
  const whole = wholeShipDate(queries.map((one) => one.data))

  return <div role="group" aria-label={t('Ship dates')} className="ui-stack--snug">
    <button type="button" disabled={wanted.length === 0} title={wanted.length === 0 ? t('Choose an item and a quantity first.') : undefined}
      onClick={() => { if (shown) queries.forEach((one) => void one.refetch()); else setAskedKey(key) }}>{t('Find the ship date')}</button>
    {shown && queries.map((one, at) => one.data ? <ItemDates key={one.data.itemId} found={one.data} />
      : one.isError ? <p key={wanted[at].itemId} role="alert">{errorMessage(one.error, t('Could not read the projected stock.'))}</p>
        : <p key={wanted[at].itemId} role="status">{t('Reading the projected stock...')}</p>)}
    {shown && !whole && wanted.length > 1 && queries.every((one) => one.data?.earliestShipOn)
      && <p className="ui-flush inspector-hint">{t('No day is known when all of these can leave together.')}</p>}
    {whole && <button type="button" onClick={() => onDueDate(whole)}>{t('Use {date} as the due date', { date: whole })}</button>}
  </div>
}

function ItemDates({ found }: { found: ProjectedStockDto }) {
  const quantity = `${formatQty(found.quantity)} ${found.unitCode ?? ''}`.trim()
  return <section aria-label={found.itemCode}>
    <p className="ui-flush" role="status">{found.earliestShipOn
      ? found.earliestShipOn === found.today ? t('{item}: {quantity} can leave today.', { item: found.itemCode, quantity })
        : t('{item}: {quantity} can leave on {date}.', { item: found.itemCode, quantity, date: found.earliestShipOn })
      : t('{item}: no day is known for {quantity}. Buy or make more first.', { item: found.itemCode, quantity })}</p>
    {found.shipWindows[0]?.to && <p className="ui-flush inspector-hint">{found.shipWindows[1]
      ? t('Only until {date}, as stock expires or is needed after it. Then again from {again}.',
        { date: found.shipWindows[0].to, again: found.shipWindows[1].from })
      : t('Only until {date}, as stock expires or is needed after it.', { date: found.shipWindows[0].to })}</p>}
    {found.shortOn && <p className="ui-flush inspector-hint">{t('Confirmed orders and work orders already need more than there is on {date}.', { date: found.shortOn })}</p>}
    {found.uncountedWorkOrders.length > 0 && <p className="ui-flush inspector-hint">{t('Work orders whose materials cannot be worked out are not counted: {numbers}',
      { numbers: found.uncountedWorkOrders.join(', ') })}</p>}
    <details>
      <summary>{t('Stock day by day')}</summary>
      <div className="ui-scroll-x"><table aria-label={t('Projected stock of {item}', { item: found.itemCode })} data-width="full" data-align="left">
        <thead><tr><th>{t('Date')}</th><th>{t('Document')}</th><th className="num">{t('In or out')}</th><th className="num">{t('Stock left')}</th></tr></thead>
        <tbody>
          <tr><td className="ui-nowrap-text">{found.today}</td><td>{t('Free to ship now')}</td><td className="num" />
            <td className="num">{formatQty(found.available)}</td></tr>
          {found.moves.map((move, at) => <tr key={at}>
            <td className="ui-nowrap-text">{move.date}{move.documentDate !== move.date && <div className="inspector-hint">{ownDay(move)}</div>}</td>
            <td>{documentOf(move)}</td><td className="num">{signed(move.quantity)}</td><td className="num">{formatQty(move.balance)}</td></tr>)}
          {found.uncertain.map((move, at) => <tr key={`u${at}`} className="is-off">
            <td className="ui-nowrap-text">{ownDay(move)}</td>
            <td>{documentOf(move)}</td><td className="num">{signed(move.quantity)}</td><td>{t('not counted')}</td></tr>)}
        </tbody>
      </table></div>
    </details>
  </section>
}

function ownDay(move: StockMoveDto) {
  if (move.kind === 'expiry') return t('good until {date}', { date: move.documentDate ?? '' })
  // Output for no order line: its planned end, which nothing holds it to.
  if (move.kind === 'work_order' && move.quantity > 0) return move.documentDate ? t('planned for {date}', { date: move.documentDate }) : t('no date')
  return move.documentDate ? t('late, was {date}', { date: move.documentDate }) : t('no date')
}

function documentOf(move: StockMoveDto) {
  const named = [move.number, move.partnerName].filter(Boolean).join(' · ')
  if (move.kind === 'expiry') return t('LOT {lot} expires', { lot: named })
  if (move.kind === 'work_order') return move.quantity > 0 ? t('Work order {order} (makes)', { order: named }) : t('Work order {order} (uses)', { order: named })
  return named
}

function signed(quantity: number) {
  return quantity > 0 ? `+${formatQty(quantity)}` : formatQty(quantity)
}
