import { describe, expect, it } from 'vitest'
import type { SheetResultDto } from '../../../entities/sales/api/useValueSheets'
import { looked, sheetShown, valueRowsFromCsv, valueSheetCsv } from './valueSheetModel'

const row = (line: number, outcome: SheetResultDto['rows'][number]['outcome'], version: number | null = null) =>
  ({ line, outcome, partnerName: null, itemCode: null, itemName: null, changes: [], version, message: null })

describe('a sheet of values', () => {
  it('reads other names of the columns and says which it passes over', () => {
    expect(valueRowsFromCsv('sales-prices', '거래처명,품번,판매 단가,규격\n가상,BR-1,"1,200",대\n')).toEqual({ ok: true, ignored: ['규격'],
      rows: [{ partnerName: '가상', itemCode: 'BR-1', unitPrice: '1,200' }] })
  })

  it('needs whose value it is and a value', () => {
    expect(valueRowsFromCsv('sales-prices', '품번,단가\nA,1')).toMatchObject({ error: 'noKey' })
    expect(valueRowsFromCsv('supplier-items', '품번,단가\nA,1')).toMatchObject({ ok: true })
    expect(valueRowsFromCsv('customer-item-codes', '고객,품번\nA,1')).toMatchObject({ error: 'noValue' })
    expect(valueRowsFromCsv('sales-prices', '고객,거래처명,품번,단가\nA,B,1,2')).toMatchObject({ error: 'duplicate' })
  })

  it('reads what it exports, text that looks like a formula too', () => {
    const rows = [{ partnerCode: 'C-1', partnerName: '=가상', itemCode: '-7', itemName: '빵, 큰 것', unitPrice: 1200.5, note: null }]
    expect(valueSheetCsv('sales-prices', rows)).toContain("'=가상")
    expect(valueRowsFromCsv('sales-prices', valueSheetCsv('sales-prices', rows))).toEqual({ ok: true, ignored: [],
      rows: [{ partnerCode: 'C-1', partnerName: '=가상', itemCode: '-7', itemName: '빵, 큰 것', unitPrice: '1200.5', note: '' }] })
  })

  it('sends only what was looked at and does something, with its line and version', () => {
    const look = { dryRun: true, added: 1, changed: 1, same: 1, refused: 1, rows: [row(2, 'same', 3), row(3, 'changed', 4), row(4, 'refused'), row(5, 'added')] }
    expect(looked([{ a: '1' }, { a: '2' }, { a: '3' }, { a: '4' }], look)).toEqual([{ a: '2', line: 3, version: 4 }, { a: '4', line: 5, version: null }])
    expect(sheetShown(look.rows).map((one) => one.line)).toEqual([4, 3, 5])
  })
})
