import type { SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'

export type QuoteTaxType = 'taxable' | 'zero_rated' | 'exempt'

export interface QuoteAmounts {
  /** Each line's supply amount, by line id: quantity times unit price, half up to the won. */
  lines: Record<string, number>
  supply: number
  tax: number
  total: number
}

/**
 * A quote's amounts the way its invoice will work them out (docs/architecture/adr/ADR-064-quote-print.md decision 3, ADR-056
 * decision 4): each line half up to the won, the tax 10% of the supply total cut to the won when taxable, 0 otherwise.
 */
export function quoteAmounts(order: { lines: Pick<SalesOrderDto['lines'][number], 'lineId' | 'quantity' | 'unitPrice'>[] }, taxType: QuoteTaxType): QuoteAmounts {
  const lines: Record<string, number> = {}
  let supply = 0
  for (const line of order.lines) {
    const amount = halfUp(line.quantity * line.unitPrice)
    lines[line.lineId] = amount
    supply += amount
  }
  const tax = taxType === 'taxable' ? Math.floor((supply * 10 + 1e-6) / 100) : 0
  return { lines, supply, tax, total: supply + tax }
}

/** Half up to the won; a product like 1.005 × 1000 that floats just under .5 still rounds up. */
function halfUp(value: number): number {
  return Math.floor(value + 0.5 + 1e-9)
}

/** The day a quote dated `date` (yyyy-mm-dd) is good until, `days` later. */
export function validUntil(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const until = new Date(Date.UTC(year, month - 1, day + days))
  return until.toISOString().slice(0, 10)
}
