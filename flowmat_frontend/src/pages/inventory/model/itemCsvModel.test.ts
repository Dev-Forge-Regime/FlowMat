import { describe, expect, it } from 'vitest'
import type { ItemDto } from '../../../shared/types/api'
import { ITEM_CSV_HEADER, itemsCsv, parseCsv, rowsFromCsv, rowsWithoutUnit } from './itemCsvModel'

describe('parseCsv', () => {
  it('reads quoted cells with commas, doubled quotes and line breaks, and drops the byte order mark', () => {
    expect(parseCsv('\ufeffa,b\r\n"x, y","say ""hi""\nthere"\n\n1,\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
      ['1', ''],
    ])
  })

  it.each([
    ['a,"unterminated', 'A quoted CSV cell is not closed.'],
    ['a,b"c', 'A quote may only start an empty CSV cell.'],
    ['a,"b"x', 'A quoted cell must be followed by a comma or the end of its row.'],
  ])('rejects malformed CSV quoting in %s', (text, error) => {
    expect(() => parseCsv(text)).toThrow(error)
  })
})

describe('rowsFromCsv', () => {
  it('maps columns by header name, in any order and with aliases', () => {
    const result = rowsFromCsv('Name,Code,Unit Cost,colour\nFlour,FLR-1,1.5,white\n')
    expect(result).toEqual({ ok: true, rows: [{ itemCode: 'FLR-1', itemName: 'Flour', unitCost: '1.5' }], ignored: ['colour'] })
  })

  it.each([
    ['item_code,unit_cost,cost', 'SUG-1,50,5', 'unit_cost'],
    ['item_code,barcode,EAN', 'SUG-1,123,456', 'barcode'],
    ['Code,item_code,item_name', 'SUG-1,FLR-1,Flour', 'Code'],
  ])('refuses ambiguous item columns %s instead of overriding a value', (header, row, column) => {
    expect(rowsFromCsv(`${header}\n${row}\n`)).toEqual({
      ok: false, error: `Use only one ${column} column, including aliases.`,
    })
  })

  it('needs an item_code column and at least one item', () => {
    expect(rowsFromCsv('')).toEqual({ ok: false, error: 'The file is empty.' })
    expect(rowsFromCsv('name\nFlour')).toMatchObject({ ok: false })
    expect(rowsFromCsv('item_code\n')).toEqual({ ok: false, error: 'The file has no items under its header.' })
  })

  it('returns malformed quoting as a file error instead of importing shifted columns', () => {
    expect(rowsFromCsv('item_code,item_name\nFLR-1,"Flour')).toEqual({
      ok: false,
      error: 'A quoted CSV cell is not closed.',
    })
  })
})

describe('itemsCsv', () => {
  it('writes the import columns so the file can be imported again', () => {
    const flour = {
      itemId: 'i1',
      projectId: 'p',
      itemCode: 'FLR-1',
      itemName: 'Flour, fine',
      itemType: 'raw_material',
      resourceCategory: 'material',
      resourceType: null,
      unitId: 'unit_kg',
      itemStatus: 'active',
      lotManageYn: 'Y',
      safetyStockQty: 50,
      leadTimeDays: 7,
      unitCost: 1.2,
      details: { itemGroup: 'flour', spec: 'T55', barcode: '880123', sku: null, storageCondition: 'Dry', description: 'For bread,\nrolls' },
      purchaseUnit: 'bag',
      purchaseUnitQty: 25,
    } as ItemDto
    const csv = itemsCsv([flour], (unitId) => (unitId === 'unit_kg' ? 'kg' : undefined))
    expect(csv).toBe(
      '\ufeff' + ITEM_CSV_HEADER.join(',') + '\r\nFLR-1,"Flour, fine",raw_material,material,kg,active,Y,50,7,1.2,flour,T55,880123,,Dry,"For bread,\nrolls",bag,25\r\n',
    )
    const back = rowsFromCsv(csv)
    expect(back.ok && back.rows[0]).toMatchObject({
      itemCode: 'FLR-1', itemName: 'Flour, fine', unitCode: 'kg', lotTracked: 'Y', barcode: '880123', sku: '', description: 'For bread,\nrolls',
      purchaseUnit: 'bag', purchaseUnitQty: '25',
    })
  })
})

describe('rowsWithoutUnit', () => {
  const item = (itemCode: string, unitId: string | null) => ({ itemId: itemCode, itemCode, unitId }) as ItemDto
  const checked = (actions: ('create' | 'update' | 'unchanged' | 'error' | 'skipped')[]) =>
    actions.map((action, index) => ({ row: index + 1, itemCode: null, action, message: null }))

  it('names new items with the unit blank, and existing ones that have none and are given none', () => {
    const rows = [{ itemCode: 'NEW', unitCode: '' }, { itemCode: 'NEW-KG', unitCode: 'kg' }, { itemCode: 'HAS' }, { itemCode: 'NONE' },
      { itemCode: 'NONE', unitCode: 'kg' }]
    expect(rowsWithoutUnit(rows, checked(['create', 'create', 'update', 'unchanged', 'update']), [item('HAS', 'unit_kg'), item('NONE', null)]))
      .toEqual([1, 4])
  })

  it('leaves out rows that are wrong or not imported', () => {
    expect(rowsWithoutUnit([{ itemCode: 'A' }, { itemCode: 'B' }], checked(['error', 'skipped']), [])).toEqual([])
  })
})
