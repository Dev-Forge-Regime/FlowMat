import type { SalesInvoiceDto } from '../../../entities/billing/api/useBilling'

const DAY = 86_400_000

/** A customer's invoices past due on a day, the oldest due first, each with how many days late it is. */
export function pastDueInvoices(open: SalesInvoiceDto[], partnerId: string, today: string): (SalesInvoiceDto & { daysLate: number })[] {
  return open
    .filter((one) => one.partnerId === partnerId && one.balance > 0 && one.dueDate < today)
    .map((one) => ({ ...one, daysLate: Math.round((Date.parse(today) - Date.parse(one.dueDate)) / DAY) }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber))
}
