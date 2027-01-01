import { describe, expect, it } from 'vitest'
import type { SalesInvoiceDto } from '../../../entities/billing/api/useBilling'
import { pastDueInvoices } from './collectionModel'

const invoice = (invoiceNumber: string, partnerId: string, dueDate: string, balance: number) =>
  ({ invoiceId: invoiceNumber, invoiceNumber, partnerId, dueDate, balance }) as SalesInvoiceDto

describe('pastDueInvoices', () => {
  it('takes one customer\'s late balances, oldest first', () => {
    const open = [invoice('INV-3', 'a', '2041-09-19', 30), invoice('INV-1', 'a', '2041-08-21', 10), invoice('INV-4', 'a', '2041-09-20', 40),
      invoice('INV-5', 'a', '2041-09-01', 0), invoice('INV-2', 'b', '2041-08-01', 20)]
    expect(pastDueInvoices(open, 'a', '2041-09-20').map((one) => [one.invoiceNumber, one.daysLate])).toEqual([['INV-1', 30], ['INV-3', 1]])
  })
})
