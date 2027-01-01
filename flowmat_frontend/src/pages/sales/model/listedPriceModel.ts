import type { SalesPriceTierDto } from '../../../entities/sales/api/useSalesPrices'
import type { SalesLineForm } from './salesOrderModel'

export interface Listed {
  unitPrice: number
  /** The quantity and period row it is from; null for the price with neither. */
  tier: SalesPriceTierDto | null
}

/**
 * What the customer's list says for a line, as the server works it out (ADR-109 decision 3): of the rows that hold on the order
 * date and start at or below the quantity, the one that starts highest; else the price with neither; else nothing.
 */
export function listedFor(prices: { itemId: string; unitPrice: number }[], tiers: SalesPriceTierDto[], itemId: string,
  quantity: string, orderDate: string): Listed | null {
  const typed = Number(quantity.trim())
  const amount = Number.isFinite(typed) ? typed : 0
  const tier = tiers
    .filter((one) => one.itemId === itemId && one.minQuantity <= amount && one.validFrom <= orderDate
      && (one.validTo === null || orderDate <= one.validTo))
    .sort((a, b) => b.minQuantity - a.minQuantity)[0]
  if (tier) return { unitPrice: tier.unitPrice, tier }
  const base = prices.find((one) => one.itemId === itemId)
  return base ? { unitPrice: base.unitPrice, tier: null } : null
}

/**
 * The lines with their prices filled from the list: a line whose price is empty or came from the list follows it, and one a
 * person typed or saved stays. Null when nothing changes.
 */
export function fillListed(lines: SalesLineForm[], prices: { itemId: string; unitPrice: number }[], tiers: SalesPriceTierDto[],
  orderDate: string): SalesLineForm[] | null {
  let changed = false
  const next = lines.map((line) => {
    if (!line.listed && line.unitPrice.trim()) return line
    const found = line.itemId ? listedFor(prices, tiers, line.itemId, line.quantity, orderDate) : null
    const unitPrice = found ? String(found.unitPrice) : ''
    if (unitPrice === line.unitPrice && Boolean(line.listed) === Boolean(found)) return line
    changed = true
    return { ...line, unitPrice, listed: Boolean(found) }
  })
  return changed ? next : null
}
