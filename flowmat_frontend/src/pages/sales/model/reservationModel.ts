import type { ReservationInput, ReservationOptionsDto, ReservationStockDto } from '../../../entities/sales/api/useReservations'
import { formatQty } from '../../../shared/lib/formatQty'
import { t } from '../../../shared/i18n/t'
import type { PicksForm } from './shipmentModel'

/** Starts from the server's suggestion: the LOTs the line's work orders made first, then earliest expiry (ADR-066 decision 2). */
export function suggestedHolds(options: ReservationOptionsDto): PicksForm {
  return Object.fromEntries(options.lines.map((line) => [line.orderLineId,
    line.suggested.map((pick) => ({ inventoryId: pick.inventoryId, quantity: String(pick.quantity) }))]))
}

const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/

/**
 * The stock to hold, or why not: each pick more than 0 with at most four decimals, no line past what it can still hold, no record
 * past its free stock. The server checks the same against the stock as it is when the reservation is written.
 */
export function reservationPayload(options: ReservationOptionsDto, picks: PicksForm, requestId: string):
  { input: ReservationInput | null; error: string | null } {
  const lines: ReservationInput['lines'] = []
  const fromStock = new Map<string, number>()
  const available = new Map<string, number>()
  for (const line of options.lines) {
    line.stock.forEach((one) => available.set(one.inventoryId, one.availableQuantity))
    let total = 0
    for (const pick of picks[line.orderLineId] ?? []) {
      const typed = pick.quantity.trim()
      if (!pick.inventoryId && !typed) continue
      if (!pick.inventoryId) return { input: null, error: t('Line {n}: choose the stock to hold.', { n: line.lineNo }) }
      if (!DECIMAL.test(typed) || Number(typed) <= 0) {
        return { input: null, error: t('Line {n}: the quantity is more than 0, with at most four decimals.', { n: line.lineNo }) }
      }
      const quantity = Number(typed)
      total += quantity
      fromStock.set(pick.inventoryId, (fromStock.get(pick.inventoryId) ?? 0) + quantity)
      lines.push({ orderLineId: line.orderLineId, inventoryId: pick.inventoryId, quantity })
    }
    if (total > line.leftToReserve + 1e-9) {
      return { input: null, error: t('Line {n}: only {left} is left to hold.', { n: line.lineNo, left: formatQty(line.leftToReserve) }) }
    }
  }
  for (const [inventoryId, quantity] of fromStock) {
    if (quantity > (available.get(inventoryId) ?? 0) + 1e-9) {
      return { input: null, error: t('More is picked from one stock record than it has available.') }
    }
  }
  if (lines.length === 0) return { input: null, error: t('Pick the stock to hold.') }
  return { input: { salesOrderId: options.salesOrderId, requestId, lines }, error: null }
}

/** "B1 · LOT 7 · until 2041-10-01 · 5 available · made for this line", as a stock option reads. */
export function holdLabel(stock: ReservationStockDto): string {
  return [stock.location || t('no location'), stock.lotNo ? `LOT ${stock.lotNo}` : null,
    stock.expiryDate ? t('until {date}', { date: stock.expiryDate }) : null,
    t('{quantity} available', { quantity: formatQty(stock.availableQuantity) }),
    stock.madeForLine ? t('made for this line') : null].filter(Boolean).join(' · ')
}
