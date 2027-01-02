import type { TradeBy, TradeRowDto, TradeSide, TradeStatusDto } from '../../../entities/billing/api/useTradeStatus'
import { t } from '../../../shared/i18n/t'
import { csvCell } from '../../inventory/model/ledgerModel'

/** "+12.5%", "-3.0%", or null when there was nothing (or less) before to compare with. */
export function changeText(now: number, earlier: number): string | null {
  if (earlier <= 0) return null
  const percent = Math.round(((now - earlier) / earlier) * 1000) / 10
  return `${percent > 0 ? '+' : ''}${percent.toFixed(1)}%`
}

export function rowKey(row: TradeRowDto): string {
  return JSON.stringify([row.partnerId, row.itemId, row.unitCode])
}

/** The table as CSV for a spreadsheet, with a byte order mark so that Korean is read right; amounts stay numbers. */
export function tradeStatusCsv(status: TradeStatusDto, side: TradeSide, by: TradeBy): string {
  const partner = by !== 'item'
  const item = by !== 'partner'
  const pick = (who: unknown[], what: unknown[], amounts: unknown[]) => [...(partner ? who : []), ...(item ? what : []), ...amounts]
  const rows = [
    [side === 'sales' ? t('Sales') : t('Purchases'), `${status.from} ~ ${status.to}`],
    [t('Compared with'), `${status.earlierFrom} ~ ${status.earlierTo}`],
    [],
    pick([side === 'sales' ? t('Customer') : t('Supplier')], [t('Item code'), t('Item'), t('Unit'), t('Quantity'), t('Earlier quantity')],
      [t('Supply amount'), t('Earlier supply amount')]),
    ...status.rows.map((row) => pick([row.partnerName], [row.itemCode, row.itemName, row.unitCode, row.quantity, row.earlierQuantity],
      [row.supplyAmount, row.earlierSupplyAmount])),
    pick([t('Total')], [partner ? null : t('Total'), null, null, null, null], [status.supplyAmount, status.earlierSupplyAmount]),
  ]
  return '\uFEFF' + rows.map((row) => row.map((cell) => csvCell(cell as string | number | null)).join(',')).join('\r\n') + '\r\n'
}
