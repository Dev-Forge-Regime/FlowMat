import { describe, expect, it } from 'vitest'
import type { SalesInvoiceDto } from '../../../entities/billing/api/useBilling'
import { agingTotals, customerPaymentInput, openInvoices, parseWon, paymentDraft, sharesTotal, suggestAllocations,
  supplierPaymentInput, type AgingRow, type PaymentForm } from './paymentModel'

const invoice = (invoiceId: string, invoiceNumber: string, dueDate: string, balance: number, extra: Partial<SalesInvoiceDto> = {}) =>
  ({ invoiceId, invoiceNumber, dueDate, balance, partnerId: 'bakery', status: 'issued', totalAmount: balance, ...extra }) as SalesInvoiceDto

const form: PaymentForm<'bank_transfer'> = { partnerId: 'bakery', date: '2026-12-01', amount: '2,000', method: 'bank_transfer',
  reference: ' KIM ', note: '' }

describe('paymentModel', () => {
  it('fills the invoices that fall due first, as the server does', () => {
    const open = openInvoices([
      invoice('b', 'INV-0002', '2026-12-31', 2200),
      invoice('a', 'INV-0001', '2026-12-31', 1100),
      invoice('paid', 'INV-0003', '2026-11-01', 0),
      invoice('gone', 'INV-0005', '2026-11-01', 900, { status: 'cancelled' }),
      invoice('cafe', 'INV-0004', '2026-11-01', 500, { partnerId: 'cafe' }),
    ], 'bakery')
    expect(open.map((one) => one.invoiceId)).toEqual(['a', 'b'])
    const shares = suggestAllocations(open, 2000)
    expect(shares).toEqual({ a: '1100', b: '900' })
    expect(sharesTotal(shares)).toBe(2000)
    expect(suggestAllocations(open, 500)).toEqual({ a: '500', b: '' })
    // Due the same day, the lower number first, past four digits too.
    expect(openInvoices([invoice('later', 'INV-10000', '2026-12-31', 1), invoice('first', 'INV-9999', '2026-12-31', 1)], 'bakery')
      .map((one) => one.invoiceId)).toEqual(['first', 'later'])
  })

  it('reads whole won and names what goes on each invoice, for either side', () => {
    expect(parseWon('10,560')).toBe(10560)
    expect(parseWon('10.5')).toBeNull()
    expect(parseWon('0')).toBeNull()
    const open = [invoice('a', 'INV-0001', '2026-12-31', 1100), invoice('b', 'INV-0002', '2026-12-31', 2200)]
    const { draft } = paymentDraft(form, open, { a: '1100', b: '900' }, 'r1')
    expect(customerPaymentInput(draft!)).toEqual({ partnerId: 'bakery', receivedOn: '2026-12-01', amount: 2000, method: 'bank_transfer',
      reference: 'KIM', note: null, allocations: [{ invoiceId: 'a', amount: 1100 }, { invoiceId: 'b', amount: 900 }], requestId: 'r1' })
    expect(supplierPaymentInput(draft!)).toMatchObject({ paidOn: '2026-12-01', amount: 2000 })
    expect(paymentDraft(form, open, {}, 'r1').draft?.allocations).toEqual([])
    expect(paymentDraft(form, open, { a: '1200' }, 'r1').error).toBe('INV-0001 has 1,100 left to pay.')
    expect(paymentDraft(form, open, { a: '1100', b: '1000' }, 'r1').error).toBe('The invoices take 2,100, more than the 2,000 of the payment.')
    expect(paymentDraft({ ...form, amount: '1.5' }, open, {}, 'r1').error).toBe('The amount is whole won, more than 0.')
  })

  it('adds up what is owed', () => {
    const row: AgingRow = { partnerId: 'p', partnerName: 'P', invoiced: 3300, settled: 2000, balance: 1300, unapplied: 0, notDue: 1300,
      days1To30: 0, days31To60: 0, days61To90: 0, over90: 0, openInvoices: 1, oldestOpenDueDate: '2026-12-31' }
    expect(agingTotals([row, { ...row, balance: 0, notDue: 0, unapplied: 400, openInvoices: 0 }]))
      .toMatchObject({ balance: 1300, unapplied: 400, notDue: 1300, openInvoices: 1, invoiced: 6600, settled: 4000 })
  })
})
