/** What the customer called a line's item when the document was written (docs/architecture/adr/ADR-119-customer-item-codes.md). */
export interface CustomerItem {
  customerItemCode?: string | null
  customerItemName?: string | null
}

/** "C-100 · Their name", or null when the line has no code. */
export function customerItemText(line: CustomerItem): string | null {
  if (!line.customerItemCode) return null
  return line.customerItemName ? `${line.customerItemCode} · ${line.customerItemName}` : line.customerItemCode
}
