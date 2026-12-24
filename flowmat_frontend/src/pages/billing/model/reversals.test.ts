import { describe, expect, it } from 'vitest'
import { depositOpposites, depositRowsFromCsv } from './bankDepositModel'
import { withdrawalOpposites, withdrawalRowsFromCsv } from './bankWithdrawalModel'
import { reversals, type StatementLine } from './reversals'

const line = (date: string, amount: string, name: string, memo = ''): StatementLine => ({ date, amount, name, memo })
const found = (lines: StatementLine[], others: StatementLine[]) =>
  [...reversals(lines, others)].map(([at, one]) => [at, one.kind === 'unsure' ? one.why : one.kind])

describe('money that came back (ADR-100)', () => {
  it('pairs one line with the one line that takes it back soon after', () => {
    expect(found([line('2041-09-01', '5,000', '(주)예시빵집'), line('2041-09-01', '900', '예시제분')],
      [line('2041-09-03', '5000', '예시빵집')])).toEqual([[0, 'returned']])
    // Written with a minus in the same column.
    expect(found([line('2041-09-01', '5,000', '예시빵집'), line('2041-09-02', '-5,000', '예시빵집')], [])).toEqual([[0, 'returned']])
  })

  it('marks the line that is itself the money coming back, and says no direction for one day', () => {
    const one = [line('2041-09-06', '8,000', '예시제분')]
    expect(found(one, [line('2041-09-05', '8,000', '예시제분')])).toEqual([[0, 'came']])
    expect(found(one, [line('2041-09-06', '8,000', '예시제분')])).toEqual([[0, 'sameDay']])
    // Out, in, out: the one in between could belong to either side.
    expect(found(one, [line('2041-09-05', '8,000', '예시제분'), line('2041-09-07', '8,000', '예시제분')])).toEqual([[0, 'many']])
    expect(found([line('2041-09-05', '8,000', '예시제분'), line('2041-09-07', '8,000', '예시제분')], one))
      .toEqual([[0, 'many'], [1, 'many']])
    // A minus line before it undid something else.
    expect(found([...one, line('2041-09-05', '-8,000', '예시제분')], [])).toEqual([])
    expect(found(one, [line('2041-08-01', '8,000', '예시제분')])).toEqual([[0, 'far']])
  })

  it('suggests nothing when another amount or name, and says so when many or far', () => {
    const one = [line('2041-09-05', '5,000', '예시빵집')]
    expect(found(one, [line('2041-09-06', '4,000', '예시빵집')])).toEqual([])
    expect(found(one, [line('2041-09-06', '5,000', '예시제분')])).toEqual([])
    expect(found(one, [line('2041-09-04', '5,000', '예시빵집')])).toEqual([[0, 'came']])
    expect(found(one, [line('2041-09-20', '5,000', '예시빵집')])).toEqual([[0, 'far']])
    expect(found(one, [line('2041-09-06', '5,000', '예시빵집'), line('2041-09-07', '5,000', '예시빵집')])).toEqual([[0, 'many']])
    // Two alike and one return: which of the two came back is not known.
    expect(found([...one, ...one], [line('2041-09-06', '5,000', '예시빵집')])).toEqual([[0, 'many'], [1, 'many']])
  })

  it('reads the other way of a statement, two columns or one, without changing what the readers give', () => {
    const two = '거래일,출금액,입금액,기재내용\n2041-09-01,,"5,000",예시빵집\n2041-09-02,"5,000",,예시빵집\n'
    expect(depositOpposites(two)).toEqual([line('2041-09-02', '5,000', '예시빵집')])
    expect(withdrawalOpposites(two)).toEqual([line('2041-09-01', '5,000', '예시빵집')])
    const one = '거래일시,구분,거래금액,내용\n2041-09-01,입금,100,예시빵집\n2041-09-02,출금,100,예시빵집\n'
    expect(depositOpposites(one)).toEqual([line('2041-09-02', '100', '예시빵집')])
    expect(withdrawalOpposites(one)).toEqual([line('2041-09-01', '100', '예시빵집')])
    const read = depositRowsFromCsv(two)
    expect(read.ok && read.withdrawals).toBe(1)
    expect(withdrawalRowsFromCsv(two).ok).toBe(true)
    expect(depositOpposites('nothing,here\n1,2\n')).toEqual([])
  })
})
