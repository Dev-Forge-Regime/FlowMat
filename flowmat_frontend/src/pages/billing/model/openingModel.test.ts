import { describe, expect, it } from 'vitest'
import type { OpeningResultDto } from '../../../entities/billing/api/useOpeningBalances'
import { openingRowsFromCsv, openingShown, openingTemplate } from './openingModel'

describe('a sheet of opening balances', () => {
  it('reads other programs\' column names and keeps the line order', () => {
    const read = openingRowsFromCsv('거래처명,미수 금액,만기일,담당\n가상 상회,"1,000",2041-09-30,김\n둘째,,,\n')
    expect(read).toEqual({ ok: true, ignored: ['담당'], rows: [{ partnerName: '가상 상회', amount: '1,000', dueDate: '2041-09-30' },
      { partnerName: '둘째', amount: '', dueDate: '' }] })
  })

  it('needs a partner and one amount', () => {
    expect(openingRowsFromCsv('거래처명\n가상')).toMatchObject({ ok: false, error: 'noColumns' })
    expect(openingRowsFromCsv('잔액\n1')).toMatchObject({ ok: false, error: 'noColumns' })
    expect(openingRowsFromCsv('거래처명,잔액,미수금\n가상,1,2')).toMatchObject({ ok: false, error: 'duplicate', column: '미수금' })
  })

  it('reads the sheet it gives to fill in', () => {
    const read = openingRowsFromCsv(openingTemplate([{ partnerCode: 'C-1', businessNumber: null, partnerName: '=가상' }]))
    expect(read).toMatchObject({ ok: true, ignored: [], rows: [{ partnerCode: 'C-1', partnerName: '=가상', amount: '' }] })
  })

  it('shows what needs a look first and counts lines with no balance', () => {
    const row = (at: number, outcome: OpeningResultDto['rows'][number]['outcome']) => ({ row: at, outcome, partnerId: null, partnerName: null,
      amount: null, date: null, dueDate: null, reference: null, number: null, message: null })
    const shown = openingShown({ dryRun: true, entered: 2, totalAmount: 0, refused: 1,
      rows: [row(1, 'entered'), row(2, 'nothing'), row(3, 'refused'), row(4, 'entered')] })
    expect(shown.rows.map((one) => one.row)).toEqual([3, 1, 4])
    expect(shown.nothing).toBe(1)
  })
})
