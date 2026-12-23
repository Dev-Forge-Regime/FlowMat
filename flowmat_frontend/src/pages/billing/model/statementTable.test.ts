import { describe, expect, it } from 'vitest'
import { depositRowsFromCsv } from './bankDepositModel'
import { withdrawalRowsFromCsv } from './bankWithdrawalModel'

// Shapes banks' downloads take (ADR-098), with made-up rows only.
const deposits = (text: string) => {
  const read = depositRowsFromCsv(text)
  return read.ok ? read.rows.map((row) => [row.receivedOn, row.amount, row.depositor, row.memo]) : read.error
}
const withdrawals = (text: string) => {
  const read = withdrawalRowsFromCsv(text)
  return read.ok ? read.rows.map((row) => [row.paidOn, row.amount, row.payee]) : read.error
}

describe('bank statement shapes', () => {
  it('finds the title row under notice lines and leaves out the total', () => {
    const file = '거래내역조회,,,\n조회기간,2041.09.01 ~ 2041.09.30,,\n\n거래일시,적요,기재내용,찾으신금액,맡기신금액,거래후 잔액\n'
      + '2041.09.01 10:22:11,타행,예시빵집,,"5,000","5,000"\n2041.09.02 09:00:00,이체,예시제분,"3,000",,"2,000"\n합계,,,"3,000","5,000",\n총 2건,,,,,\n'
    expect(deposits(file)).toEqual([['2041.09.01 10:22:11', '5,000', '예시빵집', '타행']])
    expect(withdrawals(file)).toEqual([['2041.09.02 09:00:00', '3,000', '예시제분']])
  })

  it('reads names with their unit, and two-line titles', () => {
    expect(deposits('거래 일자,입금(원),출금(원),거래내용\n2041-09-01,100,,예시빵집\n')).toEqual([['2041-09-01', '100', '예시빵집', '']])
    expect(withdrawals('거래일자,금액,,거래내용\n,출금(원),입금(원),\n2041-09-01,700,,예시제분\n2041-09-02,,900,예시빵집\n'))
      .toEqual([['2041-09-01', '700', '예시제분']])
    expect(withdrawals('거래일시,지급(원),입금(원),기재내용\n2041-09-01,800원,,예시유업\n')).toEqual([['2041-09-01', '800원', '예시유업']])
  })

  it('takes the way of a single amount column from a marker or a minus sign, and guesses neither', () => {
    const marked = '거래일시,구분,거래금액,내용\n2041-09-01,입금,"5,000",예시빵집\n2041-09-02,출금,"3,000",예시제분\n'
    expect(deposits(marked)).toEqual([['2041-09-01', '5,000', '예시빵집', '']])
    expect(withdrawals(marked)).toEqual([['2041-09-02', '3,000', '예시제분']])
    const signed = '거래일시,거래금액,내용\n2041-09-01,"+5,000",예시빵집\n2041-09-02,"-3,000",예시제분\n'
    expect(deposits(signed)).toEqual([['2041-09-01', '5,000', '예시빵집', '']])
    expect(withdrawals(signed)).toEqual([['2041-09-02', '3,000', '예시제분']])
    expect(deposits('거래일시,거래금액,내용\n2041-09-01,"5,000",예시빵집\n')).toBe('noColumns')
    // A marker that says neither way: shown, so that the server says the amount cannot be read.
    expect(withdrawals('거래일시,구분,거래금액,내용\n2041-09-01,기타,100,예시제분\n')).toEqual([['2041-09-01', '? 100', '예시제분']])
  })

  it('reads a file it read before the same way: looser names count only for a column no known name has', () => {
    expect(deposits('거래일,입금액,기재내용,거래내용\n2041-09-01,100,예시빵집,다른말\n')).toEqual([['2041-09-01', '100', '예시빵집', '']])
    expect(deposits('거래일,입금액,보낸분,내용\n2041-09-01,100,첫째,둘째\n')).toEqual([['2041-09-01', '100', '둘째', '']])
    expect(withdrawals('거래일,출금액,내용,받는분,거래기록사항\n2041-09-01,100,내용말,받는사람,기록\n'))
      .toEqual([['2041-09-01', '100', '받는사람']])
  })

  it('keeps a row whose date it cannot read, for the server to say so', () => {
    expect(deposits('거래일,입금액,입금자\n9월 3일,100,예시빵집\n')).toEqual([['9월 3일', '100', '예시빵집', '']])
  })

  // What `dev` read from these before ADR-098, taken from its readers: the memo and the name are part of a row's request id,
  // so reading another column would record the same file twice.
  it('takes the same columns as before: withdrawals by the order of the names, deposits the last one', () => {
    const paid = (text: string) => {
      const read = withdrawalRowsFromCsv(text)
      return read.ok ? read.rows.map((row) => [row.paidOn, row.amount, row.payee, row.memo]) : read.error
    }
    expect(paid('거래일,출금액,받는분,적요,메모\n2041-09-01,100,예시제분,타행이체,9월 대금\n'))
      .toEqual([['2041-09-01', '100', '예시제분', '9월 대금']])
    expect(paid('거래일시,거래일,출금액,받는분\n2041-09-02 10:00,2041-09-01,100,예시제분\n'))
      .toEqual([['2041-09-01', '100', '예시제분', '']])
    expect(paid('거래일,출금액,내용,내용\n2041-09-01,100,,둘째\n')).toEqual([['2041-09-01', '100', '', '']])
    expect(paid('거래일,지급금액,출금액,예금주,받는분,비고,메모\n2041-09-01,7,100,예금주말,,비고말,\n'))
      .toEqual([['2041-09-01', '100', '예금주말', '비고말']])
    expect(paid('거래일,출금액,받는분,송금메모\n2041-09-01,100,예시제분,보낸말\n')).toEqual([['2041-09-01', '100', '예시제분', '']])

    expect(deposits('거래일,입금액,기재내용,보낸분,적요,메모\n2041-09-01,100,첫째,둘째,적요말,메모말\n'))
      .toEqual([['2041-09-01', '100', '둘째', '메모말']])
    expect(deposits('거래일시,거래일,입금액,입금자\n2041-09-02 10:00,2041-09-01,100,예시빵집\n'))
      .toEqual([['2041-09-01', '100', '예시빵집', '']])
    expect(deposits('거래일,입금액,내용,내용\n2041-09-01,100,첫째,\n')).toEqual([['2041-09-01', '100', '', '']])
    expect(deposits('거래일,입금액,입금자,송금메모\n2041-09-01,100,예시빵집,보낸말\n')).toEqual([['2041-09-01', '100', '예시빵집', '']])
  })

  it('never takes a cancelled or taken-back amount for money that moved', () => {
    const file = '거래일시,구분,거래금액,내용\n2041-09-02,입금,"-5,000",예시빵집\n2041-09-02,입금취소,"5,000",예시빵집\n'
      + '2041-09-02,출금정정,"700",예시제분\n2041-09-02,출금,"900",예시제분\n2041-09-02,취소,"100",예시유업\n'
    expect(deposits(file)).toEqual([['2041-09-02', '? -5,000', '예시빵집', ''], ['2041-09-02', '? 5,000', '예시빵집', ''],
      ['2041-09-02', '? 100', '예시유업', '']])
    expect(withdrawals(file)).toEqual([['2041-09-02', '? 700', '예시제분'], ['2041-09-02', '900', '예시제분'],
      ['2041-09-02', '? 100', '예시유업']])
  })

  it('reads withdrawals a bank writes with a minus, and leaves the odd one among plain ones', () => {
    expect(withdrawals('거래일시,구분,거래금액,내용\n2041-09-01,출금,"-100",예시제분\n2041-09-02,출금,"-200",예시유업\n'))
      .toEqual([['2041-09-01', '100', '예시제분'], ['2041-09-02', '200', '예시유업']])
    expect(withdrawals('거래일시,구분,거래금액,내용\n2041-09-01,출금,"100",예시제분\n2041-09-02,출금,"-200",예시유업\n'))
      .toEqual([['2041-09-01', '100', '예시제분'], ['2041-09-02', '? -200', '예시유업']])
  })

  it('reads two columns under a title called the amount as two columns, with or without a kind column', () => {
    const plain = '거래일자,거래금액,,거래내용\n,출금,입금,\n2041-09-01,700,,예시제분\n2041-09-02,,900,예시빵집\n'
    const kinds = '거래일자,구분,거래금액,,거래내용\n,,출금,입금,\n2041-09-01,이체,700,,예시제분\n2041-09-02,이체,,900,예시빵집\n'
    for (const file of [plain, kinds]) {
      expect(withdrawals(file)).toEqual([['2041-09-01', '700', '예시제분']])
      expect(deposits(file)).toEqual([['2041-09-02', '900', '예시빵집', '']])
    }
  })
})
