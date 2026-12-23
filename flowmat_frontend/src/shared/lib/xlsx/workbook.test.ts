import { describe, expect, it } from 'vitest'
import { textRows, workbook, zip } from '../../../../e2e/support/xlsx'
import { depositRowsFromCsv } from '../../../pages/billing/model/bankDepositModel'
import { entriesFromSheet } from '../../../pages/inventory/model/countSheetModel'
import { parseCsv } from '../../../pages/inventory/model/itemCsvModel'
import { numberText } from './cellValue'
import { XLSX_LIMITS, XlsxError } from './errors'
import { sheetCsv, tableCsv } from './tableCsv'
import { openWorkbook, sniff } from './workbook'
import { openZip } from './zip'

const rowsOf = async (bytes: Uint8Array, sheet = 0) => (await openWorkbook(bytes)).sheets[sheet].rows()

const problemOf = async (work: Promise<unknown>) => {
  try {
    await work
  } catch (error) {
    if (error instanceof XlsxError) return error.cell ? `${error.problem} ${error.cell}` : error.problem
    throw error
  }
  return 'read'
}

const one = (cells: string, parts: Parameters<typeof workbook>[1] = {}) =>
  rowsOf(workbook([{ name: 'S', rows: `<row r="1">${cells}</row>` }], parts))

describe('the values of a workbook', () => {
  it('keeps text as it is: leading zeros, long codes, formula-like text, commas, quotes and line breaks', async () => {
    const texts = ['00123', '8801234567893', '12345678901234567890', '=1+1', '+82', '-5', '@name', 'a, b', 'say "hi"', 'two\nlines', ' padded ', '한글 & <tag>']
    const rows = await rowsOf(workbook([{ name: 'S', rows: [texts] }]))
    expect(rows[0]).toEqual(texts)
    // And it survives the CSV the import screens read.
    expect(parseCsv(tableCsv(rows))[0]).toEqual(texts)
  })

  it('reads shared strings, joining formatted runs and leaving out phonetic guides', async () => {
    const strings = '<si><t>plain</t></si><si><r><rPr><b/></rPr><t>bo</t></r><r><t xml:space="preserve">ld </t></r></si>'
      + '<si><t>漢字</t><rPh sb="0" eb="2"><t>かんじ</t></rPh></si><si><t>a_x000D_b &#48;&#x31;</t></si><si><t/></si>'
    const cells = [0, 1, 2, 3, 4].map((i) => `<c r="${'ABCDE'[i]}1" t="s"><v>${i}</v></c>`).join('')
    expect((await one(cells, { strings }))[0]).toEqual(['plain', 'bold ', '漢字', 'a\rb 01'])
  })

  it('writes numbers as the value Excel holds, without binary tails or exponents', () => {
    expect(['0', '-12', '1500000', '0.5', '123.45', '0.30000000000000004', '0.10000000000000001', '1.2345678901234501E+19',
      '1.0000000000000001E-7', '8801234567893', '2.5E3', '12345678901234567'].map(numberText)).toEqual([
      '0', '-12', '1500000', '0.5', '123.45', '0.3', '0.1', '12345678901234500000', '0.0000001', '8801234567893', '2500',
      '12345678901234567'])
  })

  it('reads dates and times by their formats, in the 1900 and 1904 systems, and pads a zero format', async () => {
    const styles = '<numFmts><numFmt numFmtId="164" formatCode="yyyy&quot;년&quot; m&quot;월&quot; d&quot;일&quot;"/>'
      + '<numFmt numFmtId="165" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="166" formatCode="00000"/>'
      + '<numFmt numFmtId="167" formatCode="[h]:mm"/><numFmt numFmtId="168" formatCode="#,##0&quot;days&quot;"/></numFmts>'
      + `<cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs>${[0, 14, 164, 165, 166, 20, 167, 168, 31].map((id) => `<xf numFmtId="${id}"/>`).join('')}</cellXfs>`
    const cell = (column: string, style: number, value: string) => `<c r="${column}1" s="${style}"><v>${value}</v></c>`
    const cells = cell('A', 0, '46000') + cell('B', 1, '46000') + cell('C', 2, '46000.75') + cell('D', 3, '46000.5625')
      + cell('E', 4, '123') + cell('F', 5, '0.5625') + cell('G', 6, '1.5') + cell('H', 7, '1234') + cell('I', 8, '61')
    expect((await one(cells, { styles }))[0]).toEqual(
      ['46000', '2025-12-09', '2025-12-09', '2025-12-09 13:30:00', '00123', '13:30:00', '1.5', '1234', '1900-03-01'])
    const early = cell('A', 1, '1') + cell('B', 1, '59') + cell('C', 1, '60')
    expect((await one(early, { styles }))[0]).toEqual(['1900-01-01', '1900-02-28', '1900-02-29'])
    expect((await one(cell('A', 1, '44538'), { styles, date1904: true }))[0]).toEqual(['2025-12-09'])
  })

  it('takes the saved result of a formula, booleans, errors, ISO dates, and leaves blanks in place', async () => {
    const cells = '<c r="A1"><f>1+2</f><v>3</v></c><c r="C1" t="str"><f>"a"&amp;"b"</f><v>ab</v></c><c r="D1" t="b"><v>1</v></c>'
      + '<c r="E1" t="b"><v>0</v></c><c r="F1" t="e"><v>#N/A</v></c><c r="G1" t="d"><v>2026-01-02T00:00:00</v></c><c r="H1" s="1"/>'
    expect((await one(cells))[0]).toEqual(['3', '', 'ab', 'TRUE', 'FALSE', '#N/A', '2026-01-02'])
  })

  it('refuses a formula saved without a result rather than reading it as blank', async () => {
    expect(await problemOf(one('<c r="B1"><f>A1*2</f></c>'))).toBe('formulaWithoutValue B1')
  })

  it('refuses a formula whose saved result is empty, and keeps an empty text result', async () => {
    // openpyxl writes <v></v>; others write <v/>.
    for (const saved of ['<v></v>', '<v/>']) {
      expect(await problemOf(one(`<c r="A1"><f>1+1</f>${saved}</c>`))).toBe('formulaWithoutValue A1')
      expect(await problemOf(one(`<c r="B1" t="b"><f>A1=1</f>${saved}</c>`))).toBe('formulaWithoutValue B1')
    }
    expect(await problemOf(one('<c r="C1"><f t="shared" si="0"/><v></v></c>'))).toBe('formulaWithoutValue C1')
    const cells = '<c r="A1" t="str"><f>""</f><v></v></c><c r="B1" t="str"><f>""</f><v/></c><c r="C1" t="s"><v></v></c><c r="D1"><v/></c><c r="E1"><v>1</v></c>'
    expect((await one(cells, { strings: '<si><t>not this</t></si>' }))[0]).toEqual(['', '', '', '', '1'])
  })

  it('shows the leading zeros a number format shows', async () => {
    const formats = ['0##\\-####\\-####', '000-00-00000', '000\\-00\\-00000', '0##-####-####', '0##', '#,##0', '0', '(00) 0000']
    const styles = `<numFmts>${formats.map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${code}"/>`).join('')}</numFmts>`
      + `<cellXfs>${formats.map((_, i) => `<xf numFmtId="${164 + i}"/>`).join('')}</cellXfs>`
    const read = async (style: number, value: number) => (await one(`<c r="A1" s="${style}"><v>${value}</v></c>`, { styles }))[0][0]
    // The same digits Excel and LibreOffice show: one zero for a Seoul number, not one for every place left.
    expect(await Promise.all([read(0, 1012345678), read(0, 212345678), read(1, 123456789), read(2, 123456789), read(3, 212345678),
      read(4, 5), read(4, 1012345678), read(5, 1234), read(6, 7), read(7, 21234)])).toEqual(
      ['01012345678', '0212345678', '0123456789', '0123456789', '0212345678', '05', '1012345678', '1234', '7', '021234'])
  })

  it('does not move a day by rounding', async () => {
    const styles = '<cellXfs><xf numFmtId="0"/><xf numFmtId="22"/><xf numFmtId="14"/></cellXfs>'
    // 2026-12-01 23:59:59.999, then midnight of the 2nd short by a binary error.
    const late = 46357 + 86_399.999 / 86_400
    const midnight = 46358 - 1e-10
    const cells = `<c r="A1" s="1"><v>${late}</v></c><c r="B1" s="2"><v>${late}</v></c><c r="C1" s="1"><v>${midnight}</v></c>`
    expect((await one(cells, { styles }))[0]).toEqual(['2026-12-01 23:59:59', '2026-12-01', '2026-12-02 00:00:00'])
  })

  it('keeps empty rows in their places and reads cells without references in order', async () => {
    const bytes = workbook([{ name: 'S', rows: '<row r="2"><c t="inlineStr"><is><t>a</t></is></c><c><v>2</v></c></row><row r="4"><c r="B4"><v>4</v></c></row>' }])
    expect(await rowsOf(bytes)).toEqual([[], ['a', '2'], [], ['', '4']])
  })

  it('reads stored entries as well as deflated ones', async () => {
    expect(await rowsOf(workbook([{ name: 'S', rows: [['a']] }], { store: true }))).toEqual([['a']])
  })
})

describe('sheets and title rows', () => {
  it('lists every sheet with the hidden ones marked', async () => {
    const book = await openWorkbook(workbook([{ name: '설정', hidden: true, rows: [['x']] }, { name: '품목', rows: [['y']] }]))
    expect(book.sheets.map((sheet) => [sheet.name, sheet.hidden])).toEqual([['설정', true], ['품목', false]])
    expect(await book.sheets[1].rows()).toEqual([['y']])
  })

  it('finds a bank statement title row under its heading lines', async () => {
    const rows = await rowsOf(workbook([{ name: 'S', rows: [
      ['거래내역 조회'], ['계좌번호', '000-00-000000'], [], ['거래일자', '입금액', '입금자'], ['2026-12-01', '1000', '예시상사'],
    ] }]))
    const read = sheetCsv(rows, (csv) => depositRowsFromCsv(csv).ok)
    expect(read.skipped).toBe(3)
    const parsed = depositRowsFromCsv(read.csv)
    expect(parsed.ok && parsed.rows).toEqual([{ receivedOn: '2026-12-01', amount: '1000', depositor: '예시상사', memo: '', partnerId: null }])
  })

  it('finds the title row of a statement with no deposits, so the screen says there are none', () => {
    const withdrawals = [['거래내역 조회'], ['거래일자', '입금액', '입금자'], ['2026-12-01', '0', '출금']]
    for (const rows of [withdrawals, withdrawals.slice(0, 2)]) {
      const read = sheetCsv(rows, (csv) => depositRowsFromCsv(csv).ok)
      expect(read.skipped).toBe(1)
      expect(depositRowsFromCsv(read.csv)).toEqual({ ok: false, error: 'noRows' })
    }
  })

  it('reads a counted sheet saved as a workbook, counts typed as numbers', async () => {
    const rows = await rowsOf(workbook([{ name: 'S', rows: '<row r="1">'
      + ['inventory_id', 'item', 'counted'].map((name) => `<c t="inlineStr"><is><t>${name}</t></is></c>`).join('')
      + '</row><row r="2"><c t="inlineStr"><is><t>inv-1</t></is></c><c t="inlineStr"><is><t>Oats</t></is></c><c><v>12.5</v></c></row>' }]))
    const read = sheetCsv(rows, (csv) => entriesFromSheet(csv, new Set(['1'])).ok)
    expect(entriesFromSheet(read.csv, new Set(['inv-1']))).toMatchObject({ ok: true, entries: { 'inv-1': '12.5' }, filled: 1 })
  })

  it('gives the whole sheet when no row is a title row, so the screen says what is missing', () => {
    expect(sheetCsv([['a'], ['b']], () => false)).toEqual({ csv: 'a\r\nb', skipped: 0 })
    expect(sheetCsv([], () => false)).toEqual({ csv: '', skipped: 0 })
  })
})

describe('large and bad files', () => {
  it('tells the old binary and encrypted files, web pages and other files apart', async () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1])
    const html = new TextEncoder().encode('\uFEFF  <html><table></table></html>')
    expect([sniff(ole), sniff(html), sniff(new TextEncoder().encode('item_code,a'))]).toEqual(['ole', 'html', 'other'])
    expect(await problemOf(openWorkbook(ole))).toBe('oldOrEncrypted')
    expect(await problemOf(openWorkbook(html))).toBe('htmlTable')
    expect(await problemOf(openWorkbook(zip({ 'word/document.xml': '<a/>' })))).toBe('broken')
    expect(await problemOf(openWorkbook(workbook([{ name: 'S', rows: [['a']] }]).slice(0, 60)))).toBe('broken')
  })

  it('stops at the inflated size, whatever the file size', async () => {
    const bomb = zip({ big: 'x'.repeat(100_000) })
    expect(bomb.length).toBeLessThan(1_000)
    expect(await problemOf(openZip(bomb, 50_000).text('big'))).toBe('tooLarge')
    expect(await problemOf(openWorkbook(new Uint8Array(XLSX_LIMITS.fileBytes + 1)))).toBe('tooLarge')
  })

  it('stops at values past the last row or column, but not at formatting there', async () => {
    const far = (cell: string, row: number) => rowsOf(workbook([{ name: 'S', rows: `<row r="${row}">${cell}</row>` }]))
    expect(await problemOf(far('<c r="A1048576"><v>1</v></c>', 1_048_576))).toBe('tooManyRows')
    expect(await problemOf(far('<c r="XFD1"><v>1</v></c>', 1))).toBe('tooManyRows')
    expect(await far('<c r="XFD1048576" s="1"/>', 1_048_576)).toEqual([])
  })

  it('refuses a document type, so no entity is declared or fetched', async () => {
    const bytes = workbook([{ name: 'S', rows: textRows([['a']]) + '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>' }])
    expect(await problemOf(rowsOf(bytes))).toBe('broken')
  })
})
