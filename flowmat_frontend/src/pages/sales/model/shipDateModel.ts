import type { ProjectedStockDto } from '../../../entities/sales/api/useProjectedStock'
import type { SalesLineForm } from './salesOrderModel'

/** What to ask for: one entry an item, as two lines of it need their sum. Lines not filled in yet are left out. */
export function askedOf(lines: SalesLineForm[]): { itemId: string; quantity: number }[] {
  const sums = new Map<string, number>()
  for (const line of lines) {
    const quantity = Number(line.quantity.trim())
    if (!line.itemId || !Number.isFinite(quantity) || quantity <= 0) continue
    // Four decimals, as the server keeps them: 0.1 + 0.2 is asked as 0.3.
    sums.set(line.itemId, Number(((sums.get(line.itemId) ?? 0) + quantity).toFixed(4)))
  }
  return [...sums].map(([itemId, quantity]) => ({ itemId, quantity }))
}

/** The day the whole quote can leave together; null while an answer is missing or an item has no day. */
export function wholeShipDate(found: (ProjectedStockDto | undefined)[]): string | null {
  let last: string | null = null
  for (const one of found) {
    if (!one?.earliestShipOn) return null
    if (!last || one.earliestShipOn > last) last = one.earliestShipOn
  }
  return last
}
