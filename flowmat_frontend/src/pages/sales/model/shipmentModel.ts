import type { ShipmentInput, ShippingOptionsDto, ShippingStockDto } from '../../../entities/sales/api/useSalesShipments'
import { formatQty } from '../../../shared/lib/formatQty'
import { t } from '../../../shared/i18n/t'

/** One typed pick: how much of an order line leaves from one stock record. */
export interface PickForm {
  inventoryId: string
  quantity: string
}

/** The picks typed for each order line, by order line id. */
export type PicksForm = Record<string, PickForm[]>

/** Starts from the server's suggestion: earliest expiry first, filling what is left (ADR-054 decision 4). */
export function suggestedPicks(options: ShippingOptionsDto): PicksForm {
  return Object.fromEntries(options.lines.map((line) => [line.orderLineId,
    line.suggested.map((pick) => ({ inventoryId: pick.inventoryId, quantity: String(pick.quantity) }))]))
}

const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/

/**
 * The shipment to send, or why not: each pick more than 0 with at most four decimals, no line past what is left, no stock record
 * past what it has available. A line takes what it holds on a record first (ADR-066); the rest comes from the record's free stock,
 * which the lines share. The server checks the same against the stock as it is when the shipment is written.
 */
export function shipmentPayload(options: ShippingOptionsDto, picks: PicksForm, shippedOn: string, note: string, requestId: string):
  { input: ShipmentInput | null; error: string | null } {
  if (!shippedOn) return { input: null, error: t('Give the shipping date.') }
  const lines: ShipmentInput['lines'] = []
  const fromFree = new Map<string, number>()
  const free = new Map<string, number>()
  for (const line of options.lines) {
    line.stock.forEach((one) => free.set(one.inventoryId, one.availableQuantity - (one.heldForLine ?? 0)))
    const picked = new Map<string, number>()
    let total = 0
    for (const pick of picks[line.orderLineId] ?? []) {
      const typed = pick.quantity.trim()
      if (!pick.inventoryId && !typed) continue
      if (!pick.inventoryId) return { input: null, error: t('Line {n}: choose the stock it leaves from.', { n: line.lineNo }) }
      if (!DECIMAL.test(typed) || Number(typed) <= 0) {
        return { input: null, error: t('Line {n}: the quantity is more than 0, with at most four decimals.', { n: line.lineNo }) }
      }
      const quantity = Number(typed)
      total += quantity
      picked.set(pick.inventoryId, (picked.get(pick.inventoryId) ?? 0) + quantity)
      lines.push({ orderLineId: line.orderLineId, inventoryId: pick.inventoryId, quantity })
    }
    if (total > line.remainingQuantity + 1e-9) {
      return { input: null, error: t('Line {n}: only {left} is left to ship.', { n: line.lineNo, left: formatQty(line.remainingQuantity) }) }
    }
    for (const [inventoryId, quantity] of picked) {
      const held = line.stock.find((one) => one.inventoryId === inventoryId)?.heldForLine ?? 0
      fromFree.set(inventoryId, (fromFree.get(inventoryId) ?? 0) + Math.max(0, quantity - held))
    }
  }
  for (const [inventoryId, quantity] of fromFree) {
    if (quantity > (free.get(inventoryId) ?? 0) + 1e-9) {
      return { input: null, error: t('More is picked from one stock record than it has available.') }
    }
  }
  if (lines.length === 0) return { input: null, error: t('Pick what to ship.') }
  return { input: { salesOrderId: options.salesOrderId, shippedOn, note: note.trim() || null, requestId, lines }, error: null }
}

/** "B1 · LOT 7 · until 2041-10-01 · 5 available · 3 held for this line", as a stock option reads. */
export function stockLabel(stock: ShippingStockDto): string {
  return [stock.location || t('no location'), stock.lotNo ? `LOT ${stock.lotNo}` : null,
    stock.expiryDate ? t('until {date}', { date: stock.expiryDate }) : null,
    t('{quantity} available', { quantity: formatQty(stock.availableQuantity) }),
    (stock.heldForLine ?? 0) > 0 ? t('{quantity} held for this line', { quantity: formatQty(stock.heldForLine) }) : null]
    .filter(Boolean).join(' · ')
}
