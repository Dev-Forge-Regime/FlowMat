import type { SalesOrderDateChangeDto, SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { t } from '../../../shared/i18n/t'

type Dated = { dueDate?: string | null }

/** The day a line is due: its own, else the order's (docs/architecture/adr/ADR-120-order-line-due-dates.md decision 1). */
export function lineDue(order: { dueDate: string | null }, line: Dated): string | null {
  return line.dueDate ?? order.dueDate
}

/** The next day something of the order is due, and how many days its lines are due on; lines shipped in full no longer count. */
export function nextDue(order: Pick<SalesOrderDto, 'dueDate' | 'lines'>): { date: string | null; days: number } {
  const open = order.lines.filter((line) => (line.shippedQuantity ?? 0) < line.quantity)
  const days = [...new Set((open.length ? open : order.lines).map((line) => lineDue(order, line)))]
  const known = days.filter((day): day is string => day !== null).sort()
  return { date: days.length ? known[0] ?? null : order.dueDate, days: days.length }
}

export interface DueDatesForm {
  dueDate: string
  /** By line id, only lines still to ship; empty follows the order's date. */
  lines: Record<string, string>
  reason: string
}

export function dueDatesForm(order: SalesOrderDto): DueDatesForm {
  return { dueDate: order.dueDate ?? '', reason: '', lines: Object.fromEntries(order.lines
    .filter((line) => (line.shippedQuantity ?? 0) < line.quantity).map((line) => [line.lineId, line.dueDate ?? ''])) }
}

/** What to send, or null when no date moved. */
export function movedDates(order: SalesOrderDto, form: DueDatesForm): { dueDate: string | null; lines: { lineId: string; dueDate: string | null }[] } | null {
  const lines = order.lines.filter((line) => form.lines[line.lineId] !== undefined && form.lines[line.lineId] !== (line.dueDate ?? ''))
    .map((line) => ({ lineId: line.lineId, dueDate: form.lines[line.lineId] || null }))
  return lines.length || form.dueDate !== (order.dueDate ?? '') ? { dueDate: form.dueDate || null, lines } : null
}

/** "Line 2: 2041-03-01 → 2041-03-09 · reason", with words where there was or is no date. */
export function dateChangeText(one: SalesOrderDateChangeDto): string {
  const none = one.lineNo === null ? t('no date') : t("the order's date")
  const whose = one.lineNo === null ? t('Order') : t('Line {n}', { n: one.lineNo })
  return `${whose}: ${one.previousDate ?? none} → ${one.dueDate ?? none} · ${one.reason}`
}
