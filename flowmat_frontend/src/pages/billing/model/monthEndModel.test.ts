import { describe, expect, it } from 'vitest'
import type { MonthCustomerDto } from '../../../entities/billing/api/useBilling'
import { chosenCustomers, monthBefore, monthDays, monthTotals, skippedText } from './monthEndModel'

const customer = (partnerId: string, supplyAmount: number, blocked: MonthCustomerDto['blocked'] = null): MonthCustomerDto =>
  ({ partnerId, partnerName: partnerId, taxType: 'taxable', supplyAmount, shipments: [], blocked })

describe('month end', () => {
  it('knows the month before and a month\'s days', () => {
    expect(monthBefore('2041-01-15')).toBe('2040-12')
    expect(monthBefore('2041-10-31')).toBe('2041-09')
    expect(monthDays('2040-02')).toEqual({ from: '2040-02-01', to: '2040-02-29' })
  })

  it('leaves out who cannot have an invoice and who was unticked', () => {
    const all = [customer('a', 10), customer('b', 0, 'nothing_to_charge'), customer('c', 30)]
    expect(chosenCustomers(all, { leftOut: new Set(['c']), taxTypes: {} }).map((one) => one.partnerId)).toEqual(['a'])
  })

  it('cuts the tax on each invoice, not on the sum', () => {
    const choices = { leftOut: new Set<string>(), taxTypes: { c: 'exempt' as const } }
    expect(monthTotals([customer('a', 19), customer('b', 19), customer('c', 100)], choices)).toEqual({ supply: 138, tax: 2, total: 140 })
  })

  it('always says why one was skipped', () => {
    const row = { partnerId: 'a', outcome: 'skipped' as const, invoiceId: null, invoiceNumber: null, totalAmount: null }
    expect(skippedText({ ...row, reason: 'refused', message: 'Closed.' })).toBe('Closed.')
    expect(skippedText({ ...row, reason: 'refused', message: null })).not.toBe('')
  })
})
