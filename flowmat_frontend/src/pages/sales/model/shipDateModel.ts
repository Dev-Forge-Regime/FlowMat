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

/**
 * The first day the whole quote can leave together: one that is in a stretch of every item, as stock that expires can end one
 * before another begins. Null while an answer is missing or there is no such day.
 */
export function wholeShipDate(found: (ProjectedStockDto | undefined)[]): string | null {
  if (found.length === 0) return null
  const windows = found.map((one) => one?.shipWindows ?? [])
  const starts = windows.flat().map((one) => one.from).sort()
  return starts.find((day) => windows.every((own) => own.some((one) => one.from <= day && (one.to === null || day <= one.to)))) ?? null
}
