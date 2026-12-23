import { beforeEach, describe, expect, it, vi } from 'vitest'
import { depositRowsFromCsv } from './bankDepositModel'
import { withdrawalRowsFromCsv } from './bankWithdrawalModel'
import { fits, forget, pickedCsv, remember, remembered, statementRows, type Picked } from './columnChoice'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value) })
})

// Made-up rows under titles no reader knows.
const rows = statementRows('안내,,,\n때,얼마,누가,말\n2041-09-01,"5,000",예시빵집,구월\n2041-09-02,900,예시제분,\n합계,"5,900",,\n')
const picked: Picked = { header: 1, columns: { date: 0, amount: 1, name: 2, memo: 3, kind: -1 } }

describe('picked columns (ADR-098)', () => {
  it('reads the picked columns as the same rows the readers give', () => {
    const read = depositRowsFromCsv(pickedCsv('deposit', rows, picked))
    expect(read.ok && read.rows.map((row) => [row.receivedOn, row.amount, row.depositor, row.memo]))
      .toEqual([['2041-09-01', '5,000', '예시빵집', '구월'], ['2041-09-02', '900', '예시제분', '']])
    const paid = withdrawalRowsFromCsv(pickedCsv('withdrawal', rows, picked))
    expect(paid.ok && paid.rows.map((row) => row.amount)).toEqual(['5,000', '900'])
  })

  it('keeps both ways of one column apart by the picked column or a minus sign', () => {
    const marked = statementRows('때,얼마,누가,종류\n2041-09-01,100,예시빵집,입금\n2041-09-02,200,예시제분,출금\n')
    const read = depositRowsFromCsv(pickedCsv('deposit', marked, { header: 0, columns: { ...picked.columns, memo: -1, kind: 3 } }))
    expect(read.ok && read.rows.map((row) => row.amount)).toEqual(['100'])
    const signed = statementRows('때,얼마,누가\n2041-09-01,100,예시빵집\n2041-09-02,-200,예시제분\n')
    const out = withdrawalRowsFromCsv(pickedCsv('withdrawal', signed, { header: 0, columns: { ...picked.columns, memo: -1 } }))
    expect(out.ok && out.rows.map((row) => row.amount)).toEqual(['200'])
  })

  it('remembers column numbers only, for a file of the same title row and shape', () => {
    remember('deposit', rows, picked)
    const kept = [...store.values()].join()
    for (const content of ['예시', '5,000', '2041', '때', '얼마']) expect(kept).not.toContain(content)
    expect(remembered('deposit', rows)).toEqual(picked)
    // Not for the other side, nor for a file whose picked columns hold no dates or amounts.
    expect(remembered('withdrawal', rows)).toBeNull()
    const other = statementRows('때,얼마,누가,말\n예시빵집,"5,000",2041-09-01,\n')
    expect(remembered('deposit', other)).toBeNull()
    forget('deposit', rows, picked)
    expect(remembered('deposit', rows)).toBeNull()
  })

  it('does not fit columns that are not there or are mostly not dates and amounts', () => {
    expect(fits(rows, { header: 1, columns: { ...picked.columns, memo: 9 } })).toBe(false)
    expect(fits(rows, { header: 1, columns: { ...picked.columns, amount: 2 } })).toBe(false)
  })
})
