import { describe, expect, it } from 'vitest'
import { checkPaste, pastedCells, pastedDay, pastedNumber, readPaste, withColumn, type PasteContext, type PasteField } from './pasteLines'

const item = (itemId: string, itemCode: string, active = true) => ({ itemId, itemCode, itemName: itemId, active })
const context = (more: Partial<PasteContext> = {}): PasteContext => ({
  items: [item('bread', 'BR-1'), item('cake', 'CK-1'), item('old', 'OLD', false), item('twin1', 'TWIN'), item('twin2', 'twin'), item('num', '100')],
  customerCodes: [{ itemId: 'bread', customerItemCode: 'X-9' }, { itemId: 'cake', customerItemCode: 'BR-1' }], from: '2027-01-15', notBefore: true, taken: null, ...more })
const read = (text: string, more?: Partial<PasteContext>) => {
  const told = readPaste(text, context({ customerCodes: [], ...more }))
  if (!told.ok) throw new Error(told.error)
  return told.read
}

describe('pasted cells', () => {
  it('splits as a sheet copies them, quotes and all', () => {
    expect(pastedCells('a\tb\r\n"two\nlines"\t"say ""hi"""\n"3 inch\tx')).toEqual([['a', 'b'], ['two\nlines', 'say "hi"'], ['"3 inch', 'x']])
  })

  it('reads plain numbers only', () => {
    expect(['1,200', '₩1,200원', '0012.50', '０', '1200.1234'].map(pastedNumber)).toEqual(['1200', '1200', '12.5', '0', '1200.1234'])
    expect(['1,20', '12,00', '10 EA', '-5', '1.23456', '12345678901', '1e3', ''].map(pastedNumber)).toEqual(Array(8).fill(null))
  })

  it('reads days that can be read one way only', () => {
    for (const one of ['2027-01-31', '2027.1.31', '2027. 1. 31.', '2027/1/31', '20270131', '2027년 1월 31일', '1/31', '1월 31일']) {
      expect(pastedDay(one, '2027-01-15'), one).toBe('2027-01-31')
    }
    expect(pastedDay('1/10', '2027-01-15')).toBe('2028-01-10')
    for (const one of ['31/1', '1/2/2027', '27-01-31', '1.31', '2027-02-30', 'soon']) expect(pastedDay(one, '2027-01-15'), one).toBeNull()
  })
})

describe('which column is what', () => {
  it('goes by the names when there are any, and leaves one that is there twice to a person', () => {
    expect(read('품명\t품번\t수량\t단가\t납기\n빵\tBR-1\t1\t2\t1/31')).toMatchObject({ header: ['품명', '품번', '수량', '단가', '납기'],
      columns: [null, 'item', 'quantity', 'unitPrice', 'dueDate'], rows: [{ line: 2 }] })
    expect(read('품번\t고객 품번\t수량\nBR-1\tX\t1').columns).toEqual([null, null, 'quantity'])
  })

  it('goes by what is in them when there are none, without guessing between two', () => {
    expect(read('BR-1\t1,200\t1/31\nCK-1\t3\t')).toMatchObject({ header: null, columns: ['item', 'quantity', 'dueDate'] })
    expect(read('BR-1\t3\t1200').columns).toEqual(['item', null, null])
    // 100 is an item's code too, so either column could be the item.
    expect(read('BR-1\t100').columns).toEqual([null, null])
    expect(read('??\t3').columns).toEqual([null, null])
    expect(readPaste('BR-1\nCK-1', context())).toEqual({ ok: false, error: 'oneColumn' })
    expect(readPaste(' \n\t\n', context())).toEqual({ ok: false, error: 'noRows' })
  })

  it('has one column for each thing', () => {
    expect(withColumn(['item', 'quantity', null], 2, 'quantity')).toEqual(['item', null, 'quantity'])
  })
})

describe('each row', () => {
  const columns: PasteField[] = ['item', 'quantity', 'unitPrice', 'dueDate']
  const check = (rows: string[][], more?: Partial<PasteContext>) =>
    checkPaste(rows.map((cells, at) => ({ line: at + 1, cells })), columns, context(more))

  it('is a line, found by our code or the customer\'s, with no price when it says none', () => {
    expect(check([['x-9', '1,200', '', '2027.1.31'], ['ck-1', '2', '0', '']])).toMatchObject([
      { ok: true, found: { item: { itemId: 'bread' }, quantity: '1200', unitPrice: '', dueDate: '2027-01-31' } },
      { ok: true, found: { item: { itemId: 'cake' }, quantity: '2', unitPrice: '0', dueDate: '' } }])
  })

  it('is told why it is not one', () => {
    const told = check([['none', '1', '', ''], ['OLD', '1', '', ''], ['', '1', '', ''], ['CK-1', '', '', ''], ['CK-1', '1,20', '', ''],
      ['CK-1', '1', 'free', ''], ['CK-1', '1', '', '31/1'], ['CK-1', '1', '', '2027-01-01']])
    expect(told.every((one) => !one.ok && one.reason.length > 0)).toBe(true)
  })

  it('is asked about when its code is two items\', ours or the customer\'s, and takes the one chosen', () => {
    const [twin, both] = check([['TWIN', '1', '', ''], ['BR-1', '1', '', '']])
    expect(twin).toMatchObject({ ok: false, choices: [{ itemId: 'twin1' }, { itemId: 'twin2' }] })
    expect(both).toMatchObject({ ok: false, choices: [{ itemId: 'bread' }, { itemId: 'cake' }] })
    expect(checkPaste([{ line: 1, cells: ['TWIN', '1', '', ''], itemId: 'twin2' }], columns, context())).toMatchObject([{ ok: true, found: { item: { itemId: 'twin2' } } }])
  })

  it('is refused the second time where an item may be on one line only', () => {
    const told = check([['CK-1', '1', '', ''], ['CK-1', '2', '', ''], ['X-9', '1', '', '']], { taken: new Set(['bread']) })
    expect(told.map((one) => one.ok)).toEqual([true, false, false])
  })
})
