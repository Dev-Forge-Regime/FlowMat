/** Whether a date (2041-09-30) is in a closed month, closed being through a month like 2041-09 (ADR-102). */
export function inClosedMonth(closedThrough: string | null, date: string): boolean {
  return closedThrough !== null && /^\d{4}-\d{2}/.test(date) && date.slice(0, 7) <= closedThrough
}

/** The month after one like 2041-12. */
export function nextMonth(month: string): string {
  const [year, at] = month.split('-').map(Number)
  return at === 12 ? `${year + 1}-01` : `${year}-${String(at + 1).padStart(2, '0')}`
}
