import { describe, expect, it } from 'vitest'
import { planPayments, withdrawalRowsFromCsv } from './bankWithdrawalModel'

describe('withdrawalRowsFromCsv (ADR-095)', () => {
  it('reads Korean bank headers and leaves out deposits', () => {
    const read = withdrawalRowsFromCsv('\uFEFF거래일시,찾으신금액,맡기신금액,받는분,기재내용,적요\n2041.09.01 10:22,"33,000",,,예시제분,9월분\n2041.09.02,0,"5,000",,예시빵집,\n2041.09.03,500,,예시유업,이체,\n')
    expect(read).toEqual({ ok: true, rows: [
      { paidOn: '2041.09.01 10:22', amount: '33,000', payee: '예시제분', memo: '9월분', partnerId: null, allowDuplicate: false },
      { paidOn: '2041.09.03', amount: '500', payee: '예시유업', memo: '', partnerId: null, allowDuplicate: false }] })
  })

  it('needs date, withdrawal and payee columns and a withdrawal', () => {
    expect(withdrawalRowsFromCsv('date,amount,payee\n2041-09-01,100,A')).toEqual({ ok: false, error: 'noColumns' })
    expect(withdrawalRowsFromCsv('date,출금액,payee\n2041-09-01,0,A')).toEqual({ ok: false, error: 'noRows' })
    expect(withdrawalRowsFromCsv('')).toEqual({ ok: false, error: 'empty' })
  })
})

describe('planPayments', () => {
  it('fills the invoices due first, the later rows what the earlier left, and keeps the rest', () => {
    const open = [{ invoiceId: 'a', invoiceNumber: 'PIN-1', partnerId: 'p', status: 'recorded', dueDate: '2041-09-01', balance: 1000 },
      { invoiceId: 'b', invoiceNumber: 'PIN-2', partnerId: 'p', status: 'recorded', dueDate: '2041-10-01', balance: 500 }]
    const planned = planPayments([{ row: 1, partnerId: 'p', amount: 700 }, { row: 2, partnerId: 'p', amount: 1000 }], () => open)
    expect(planned.get(1)).toEqual({ shares: [{ invoiceNumber: 'PIN-1', amount: 700 }], left: 0 })
    expect(planned.get(2)).toEqual({ shares: [{ invoiceNumber: 'PIN-1', amount: 300 }, { invoiceNumber: 'PIN-2', amount: 500 }],
      left: 200 })
  })
})
