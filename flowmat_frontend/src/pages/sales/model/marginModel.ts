import type { SalesMarginDto } from '../../../entities/sales/api/useSalesMargins'

/** The first day of the month of a YYYY-MM-DD day. */
export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`
}

/** Margin over revenue in percent with one decimal; null without revenue or a whole margin. */
export function marginRate(revenue: number, margin: number | null): number | null {
  if (margin === null || revenue <= 0) return null
  return Math.round((margin / revenue) * 1000) / 10
}

/** The orders added up; margin is null when any order's cost is not whole. */
export function marginTotals(rows: SalesMarginDto[]): { revenue: number; cost: number; margin: number | null } {
  const revenue = rows.reduce((sum, one) => sum + one.revenue, 0)
  const cost = rows.reduce((sum, one) => sum + one.cost, 0)
  return { revenue, cost, margin: rows.every((one) => one.costComplete) ? revenue - cost : null }
}
