import type { AllocationInput, PaymentInput, PaymentMethod, ReceivableDto, SalesInvoiceDto } from '../../../entities/billing/api/useBilling'
import { t } from '../../../shared/i18n/t'

export const PAYMENT_METHODS: PaymentMethod[] = ['bank_transfer', 'cash', 'card', 'bill', 'other']
const MAX_AMOUNT = 999_999_999_999_999

/** The payment form as typed. */
export interface PaymentForm {
  partnerId: string
  receivedOn: string
  amount: string
  method: PaymentMethod
  reference: string
  note: string
}

/** A whole number of won from what was typed (commas and spaces allowed), or null when it is none or not more than 0. */
export function parseWon(typed: string): number | null {
  const text = typed.replace(/[,\s]/g, '')
  if (!/^\d+$/.test(text)) return null
  const value = Number(text)
  return value > 0 && value <= MAX_AMOUNT ? value : null
}

/** The customer's issued invoices with something left to pay, the ones that fall due first first. */
export function openInvoices(invoices: SalesInvoiceDto[], partnerId: string): SalesInvoiceDto[] {
  return invoices
    .filter((one) => one.partnerId === partnerId && one.status === 'issued' && one.balance > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber))
}

/**
 * What goes on each open invoice when the money fills the ones that fall due first, as the server does when no allocation is
 * named (docs/architecture/adr/ADR-057-customer-payments.md decision 3).
 */
export function suggestAllocations(open: SalesInvoiceDto[], amount: number): Record<string, string> {
  const shares: Record<string, string> = {}
  let left = amount
  for (const invoice of open) {
    const share = Math.min(invoice.balance, Math.max(left, 0))
    shares[invoice.invoiceId] = share > 0 ? String(share) : ''
    left -= share
  }
  return shares
}

/** The sum of the typed shares that are whole won; others count as 0. */
export function sharesTotal(shares: Record<string, string>): number {
  return Object.values(shares).reduce((sum, typed) => sum + (parseWon(typed) ?? 0), 0)
}

/** What the server is sent, or why not: the amounts on invoices are named, each at most its balance, together at most the payment. */
export function paymentPayload(form: PaymentForm, open: SalesInvoiceDto[], shares: Record<string, string>,
  requestId: string): { input: PaymentInput | null; error: string | null } {
  if (!form.partnerId) return { input: null, error: t('Choose a customer.') }
  if (!form.receivedOn) return { input: null, error: t('Give the date the money came in.') }
  const amount = parseWon(form.amount)
  if (amount == null) return { input: null, error: t('The amount is whole won, more than 0.') }
  const allocations: AllocationInput[] = []
  for (const invoice of open) {
    const typed = (shares[invoice.invoiceId] ?? '').trim()
    if (!typed || typed === '0') continue
    const share = parseWon(typed)
    if (share == null) return { input: null, error: t('What goes on {number} is whole won.', { number: invoice.invoiceNumber }) }
    if (share > invoice.balance) {
      return { input: null, error: t('{number} has {balance} left to pay.', { number: invoice.invoiceNumber, balance: won(invoice.balance) }) }
    }
    allocations.push({ invoiceId: invoice.invoiceId, amount: share })
  }
  const total = allocations.reduce((sum, one) => sum + one.amount, 0)
  if (total > amount) {
    return { input: null, error: t('The invoices take {total}, more than the {amount} received.', { total: won(total), amount: won(amount) }) }
  }
  const blank = (value: string) => value.trim() || null
  return { error: null, input: { partnerId: form.partnerId, receivedOn: form.receivedOn, amount, method: form.method,
    reference: blank(form.reference), note: blank(form.note), allocations, requestId } }
}

/** The totals row of the receivables. */
export function receivableTotals(rows: ReceivableDto[]): Omit<ReceivableDto, 'partnerId' | 'partnerName' | 'oldestOpenDueDate'> {
  const sum = (pick: (row: ReceivableDto) => number) => rows.reduce((total, row) => total + pick(row), 0)
  return { invoiced: sum((r) => r.invoiced), received: sum((r) => r.received), balance: sum((r) => r.balance),
    unapplied: sum((r) => r.unapplied), notDue: sum((r) => r.notDue), days1To30: sum((r) => r.days1To30),
    days31To60: sum((r) => r.days31To60), days61To90: sum((r) => r.days61To90), over90: sum((r) => r.over90),
    openInvoices: sum((r) => r.openInvoices) }
}

export function methodText(method: PaymentMethod): string {
  switch (method) {
    case 'bank_transfer': return t('Bank transfer')
    case 'cash': return t('Cash')
    case 'card': return t('Card')
    case 'bill': return t('Bill')
    default: return t('Other')
  }
}

function won(amount: number): string {
  return Math.round(amount).toLocaleString('en-US')
}
