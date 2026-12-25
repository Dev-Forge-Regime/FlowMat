import type { AllocationInput, PaymentInput, PaymentMethod } from '../../../entities/billing/api/useBilling'
import type { SupplierPaymentInput, SupplierPaymentMethod } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { compareDocumentNumbers } from '../../../shared/lib/documentNumber'

export const PAYMENT_METHODS: PaymentMethod[] = ['bank_transfer', 'cash', 'card', 'bill', 'other']
/** A supplier can also be settled by an offset, such as a return credit (ADR-058 decision 5). */
export const SUPPLIER_PAYMENT_METHODS: SupplierPaymentMethod[] = ['bank_transfer', 'cash', 'card', 'bill', 'offset', 'other']
const MAX_AMOUNT = 999_999_999_999_999

/** What a payment can go on: a sales or purchase invoice. */
export interface OpenInvoiceLike {
  invoiceId: string
  invoiceNumber: string
  partnerId: string
  status: string
  balance: number
  dueDate: string
}

/** The payment form as typed; date is the day the money came in or went out. */
export interface PaymentForm<M extends string = string> {
  partnerId: string
  date: string
  amount: string
  method: M
  reference: string
  note: string
}

/** What is owed on a date by one partner, either way (ADR-057, ADR-058); settled is what was received or paid. */
export interface AgingRow {
  partnerId: string
  partnerName: string
  invoiced: number
  settled: number
  balance: number
  unapplied: number
  notDue: number
  days1To30: number
  days31To60: number
  days61To90: number
  over90: number
  openInvoices: number
  oldestOpenDueDate: string | null
}

/** A whole number of won from what was typed (commas and spaces allowed), or null when it is none or not more than 0. */
export function parseWon(typed: string): number | null {
  const text = typed.replace(/[,\s]/g, '')
  if (!/^\d+$/.test(text)) return null
  const value = Number(text)
  return value > 0 && value <= MAX_AMOUNT ? value : null
}

/** The partner's invoices that are not cancelled and have something left to pay, the ones that fall due first first. */
export function openInvoices<T extends OpenInvoiceLike>(invoices: T[], partnerId: string): T[] {
  return invoices
    .filter((one) => one.partnerId === partnerId && one.status !== 'cancelled' && one.balance > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || compareDocumentNumbers(a.invoiceNumber, b.invoiceNumber))
}

/**
 * What goes on each open invoice when the money fills the ones that fall due first, as the server does when no allocation is
 * named (docs/architecture/adr/ADR-057-customer-payments.md decision 3).
 */
export function suggestAllocations(open: OpenInvoiceLike[], amount: number): Record<string, string> {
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

export interface PaymentDraft<M extends string> {
  partnerId: string
  date: string
  amount: number
  method: M
  reference: string | null
  note: string | null
  allocations: AllocationInput[]
  requestId: string
}

/** What the server is to be sent, or why not: the amounts on invoices named, each at most its balance, together at most the payment. */
export function paymentDraft<M extends string>(form: PaymentForm<M>, open: OpenInvoiceLike[], shares: Record<string, string>,
  requestId: string): { draft: PaymentDraft<M> | null; error: string | null } {
  if (!form.partnerId) return { draft: null, error: t('Choose a partner.') }
  if (!form.date) return { draft: null, error: t('Give the date of the payment.') }
  const amount = parseWon(form.amount)
  if (amount == null) return { draft: null, error: t('The amount is whole won, more than 0.') }
  const allocations: AllocationInput[] = []
  for (const invoice of open) {
    const typed = (shares[invoice.invoiceId] ?? '').trim()
    if (!typed || typed === '0') continue
    const share = parseWon(typed)
    if (share == null) return { draft: null, error: t('What goes on {number} is whole won.', { number: invoice.invoiceNumber }) }
    if (share > invoice.balance) {
      return { draft: null, error: t('{number} has {balance} left to pay.', { number: invoice.invoiceNumber, balance: won(invoice.balance) }) }
    }
    allocations.push({ invoiceId: invoice.invoiceId, amount: share })
  }
  const total = allocations.reduce((sum, one) => sum + one.amount, 0)
  if (total > amount) {
    return { draft: null, error: t('The invoices take {total}, more than the {amount} of the payment.', { total: won(total), amount: won(amount) }) }
  }
  const blank = (value: string) => value.trim() || null
  return { error: null, draft: { partnerId: form.partnerId, date: form.date, amount, method: form.method, reference: blank(form.reference),
    note: blank(form.note), allocations, requestId } }
}

/** A customer's payment as the server takes it (ADR-057). */
export function customerPaymentInput({ date, ...rest }: PaymentDraft<PaymentMethod>): PaymentInput {
  return { ...rest, receivedOn: date }
}

/** A payment to a supplier as the server takes it (ADR-058). */
export function supplierPaymentInput({ date, ...rest }: PaymentDraft<SupplierPaymentMethod>): SupplierPaymentInput {
  return { ...rest, paidOn: date }
}

/** The totals row of what is owed. */
export function agingTotals(rows: AgingRow[]): Omit<AgingRow, 'partnerId' | 'partnerName' | 'oldestOpenDueDate'> {
  const sum = (pick: (row: AgingRow) => number) => rows.reduce((total, row) => total + pick(row), 0)
  return { invoiced: sum((r) => r.invoiced), settled: sum((r) => r.settled), balance: sum((r) => r.balance),
    unapplied: sum((r) => r.unapplied), notDue: sum((r) => r.notDue), days1To30: sum((r) => r.days1To30),
    days31To60: sum((r) => r.days31To60), days61To90: sum((r) => r.days61To90), over90: sum((r) => r.over90),
    openInvoices: sum((r) => r.openInvoices) }
}

export function methodText(method: PaymentMethod | SupplierPaymentMethod): string {
  switch (method) {
    case 'bank_transfer': return t('Bank transfer')
    case 'cash': return t('Cash')
    case 'card': return t('Card')
    case 'bill': return t('Bill')
    case 'offset': return t('Offset')
    default: return t('Other')
  }
}

function won(amount: number): string {
  return Math.round(amount).toLocaleString('en-US')
}
