import { describe, expect, it } from 'vitest'
import { depositRowsFromCsv } from './bankDepositModel'

describe('depositRowsFromCsv (ADR-073)', () => {
  it('reads Korean bank headers and leaves out withdrawals', () => {
    const read = depositRowsFromCsv('\uFEFF거래일시,출금액,입금액,입금자명,적요\n2041.09.01 10:22,,"5,000",베이커리,9월분\n2041.09.02,3000,,,\n')
    expect(read).toEqual({ ok: true, withdrawals: 1, rows: [
      { receivedOn: '2041.09.01 10:22', amount: '5,000', depositor: '베이커리', memo: '9월분', partnerId: null }] })
  })

  it('needs date, amount and depositor columns and a deposit', () => {
    expect(depositRowsFromCsv('date,amount\n2041-09-01,100')).toEqual({ ok: false, error: 'noColumns' })
    expect(depositRowsFromCsv('date,amount,name\n2041-09-01,0,A')).toEqual({ ok: false, error: 'noRows' })
    expect(depositRowsFromCsv('')).toEqual({ ok: false, error: 'empty' })
  })
})
