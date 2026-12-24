import { describe, expect, it } from 'vitest'
import type { PartnerLedgerDto } from '../../../entities/billing/api/usePartnerLedger'
import { balanceText, entryText, ledgerFileName, ledgerStatementCsv } from './partnerLedgerModel'

const ledger: PartnerLedgerDto = { partnerId: 'p', partnerName: '=1+1 예시/상사', side: 'receivable', from: '2041-09-01',
  to: '2041-09-30', openingBalance: 100, closingBalance: -50, current: { balance: -50, invoiceBalance: 0, unapplied: 50,
    unusedReturnCredit: 0 },
  entries: [
    { date: '2041-09-02', kind: 'payment', number: '@RCV', relatedNumber: '-2+3', cancellation: false, cancelled: true,
      increase: 0, decrease: 150, balance: -50 },
    { date: '2041-09-03', kind: 'payment', number: 'RCV-0001', relatedNumber: null, cancellation: true, cancelled: false,
      increase: 150, decrease: 0, balance: 100 },
  ] }

describe('partner ledger (ADR-099)', () => {
  it('says what a balance below zero is', () => {
    expect(balanceText(-50, 'receivable')).toBe('50 (received ahead from the customer)')
    expect(balanceText(-50, 'payable')).toBe('50 (paid ahead to the supplier)')
    expect(balanceText(1000, 'payable')).toBe('1,000')
  })

  it('tells a cancellation and a cancelled entry apart in words', () => {
    expect(ledger.entries.map(entryText)).toEqual(['Payment received (cancelled later)', 'Cancellation: Payment received'])
  })

  it('keeps text that would open as a formula as text, and amounts as numbers', () => {
    const csv = ledgerStatementCsv(ledger)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain("'=1+1 예시/상사")
    expect(csv).toContain("'@RCV,'-2+3,,150,-50,received ahead from the customer")
    expect(csv).toContain('2041-09-30,Closing balance,,,,,-50,received ahead from the customer')
    expect(ledgerFileName(ledger)).toBe('ledger-receivable-=1+1-예시-상사-2041-09-30.csv')
  })
})
