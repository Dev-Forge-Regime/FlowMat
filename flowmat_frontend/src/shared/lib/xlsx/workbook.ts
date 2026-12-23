import { cellFormat, numericCellText, unescapeExcel, type CellFormat } from './cellValue'
import { XLSX_LIMITS, XlsxError } from './errors'
import { walkXml } from './xml'
import { openZip, type Zip } from './zip'

export interface Sheet {
  name: string
  hidden: boolean
  /** Every row from the first to the last with a value, as text; an empty row is an empty list. */
  rows(): Promise<string[][]>
}

export interface Workbook {
  sheets: Sheet[]
}

/** The file's kind by its first bytes: a workbook, the old binary (which encrypted workbooks also are), or a web page. */
export function sniff(bytes: Uint8Array): 'zip' | 'ole' | 'html' | 'other' {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'zip'
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return 'ole'
  const start = new TextDecoder().decode(bytes.subarray(0, 512)).replace(/^\uFEFF/, '').trimStart().toLowerCase()
  return start.startsWith('<') ? 'html' : 'other'
}

/** Gathers the text of a string item: its runs together, leaving out phonetic guides. */
function textCollector() {
  let value = ''
  let inText = false
  let phonetic = 0
  return {
    open(name: string) {
      if (name === 'rPh') phonetic++
      if (name === 't') inText = true
    },
    close(name: string) {
      if (name === 'rPh') phonetic--
      if (name === 't') inText = false
    },
    text(part: string) {
      if (inText && phonetic === 0) value += part
    },
    take() {
      const taken = unescapeExcel(value)
      value = ''
      return taken
    },
  }
}

async function sharedStrings(zip: Zip, path: string): Promise<string[]> {
  if (!zip.has(path)) return []
  const found: string[] = []
  const collect = textCollector()
  walkXml(await zip.text(path), {
    open: (name) => collect.open(name),
    close: (name) => {
      collect.close(name)
      if (name === 'si') found.push(collect.take())
    },
    text: (part) => collect.text(part),
  })
  return found
}

async function cellFormats(zip: Zip, path: string): Promise<CellFormat[]> {
  if (!zip.has(path)) return []
  const codes = new Map<number, string>()
  const ids: number[] = []
  let inCellFormats = false
  walkXml(await zip.text(path), {
    open(name, attributes) {
      if (name === 'numFmt') codes.set(Number(attributes.numFmtId), attributes.formatCode ?? '')
      if (name === 'cellXfs') inCellFormats = true
      if (name === 'xf' && inCellFormats) ids.push(Number(attributes.numFmtId ?? 0))
    },
    close(name) {
      if (name === 'cellXfs') inCellFormats = false
    },
    text() {},
  })
  return ids.map((id) => cellFormat(id, codes.get(id)))
}

/** The column of a cell reference such as AB12, from 0. */
function columnOf(reference: string): number {
  let column = 0
  for (const char of reference) {
    if (char < 'A' || char > 'Z') break
    column = column * 26 + char.charCodeAt(0) - 64
  }
  return column - 1
}

function sheetRows(xml: string, strings: string[], formats: CellFormat[], date1904: boolean): string[][] {
  const rows: string[][] = []
  const inline = textCollector()
  let rowNumber = 0
  let column = -1
  let cells = 0
  let cell: { reference: string; type: string; style: number; value: string; stored: boolean; formula: boolean } | null = null
  let inValue = false

  function finish() {
    if (!cell) return
    const inlineText = inline.take()
    let value: string
    // A formula saved without its result (<v></v>, <v/> or none) would read as blank; only a text result may be empty.
    const unsaved = !cell.stored || (cell.value === '' && cell.type !== 'str')
    if (cell.formula && unsaved) throw new XlsxError('formulaWithoutValue', cell.reference)
    if (cell.type === 'inlineStr') value = inlineText
    else if (unsaved) value = ''
    else if (cell.type === 's') {
      const found = strings[Number(cell.value)]
      if (found === undefined) throw new XlsxError('broken')
      value = found
    } else if (cell.type === 'str') value = unescapeExcel(cell.value)
    else if (cell.type === 'b') value = cell.value.trim() === '1' ? 'TRUE' : 'FALSE'
    else if (cell.type === 'e') value = cell.value
    else if (cell.type === 'd') value = cell.value.replace('T00:00:00', '').replace('T', ' ')
    else value = numericCellText(cell.value, formats[cell.style] ?? cellFormat(0, undefined), date1904)
    cell = null
    if (value === '') return
    if (rowNumber > XLSX_LIMITS.rows || column >= XLSX_LIMITS.columns) throw new XlsxError('tooManyRows')
    if (++cells > XLSX_LIMITS.cells) throw new XlsxError('tooManyCells')
    while (rows.length < rowNumber) rows.push([])
    const row = rows[rowNumber - 1]
    while (row.length < column) row.push('')
    row[column] = value
  }

  walkXml(xml, {
    open(name, attributes) {
      if (name === 'row') {
        rowNumber = attributes.r ? Number(attributes.r) : rowNumber + 1
        column = -1
      } else if (name === 'c') {
        column = attributes.r ? columnOf(attributes.r) : column + 1
        cell = {
          reference: attributes.r ?? `row ${rowNumber}`, type: attributes.t ?? 'n', style: Number(attributes.s ?? 0),
          value: '', stored: false, formula: false,
        }
      } else if (cell && name === 'v') {
        cell.stored = true
        inValue = true
      } else if (cell && name === 'f') cell.formula = true
      else if (cell) inline.open(name)
    },
    close(name) {
      if (name === 'c') finish()
      else if (name === 'v') inValue = false
      else if (cell) inline.close(name)
    },
    text(part) {
      if (inValue && cell) cell.value += part
      else if (cell) inline.text(part)
    },
  })
  return rows
}

/** Opens an .xlsx workbook. Sheets are read when asked for. */
export async function openWorkbook(bytes: Uint8Array): Promise<Workbook> {
  if (bytes.length > XLSX_LIMITS.fileBytes) throw new XlsxError('tooLarge')
  const kind = sniff(bytes)
  if (kind === 'ole') throw new XlsxError('oldOrEncrypted')
  if (kind === 'html') throw new XlsxError('htmlTable')
  const zip = openZip(bytes)
  if (!zip.has('xl/workbook.xml')) throw new XlsxError('broken')

  const targets = new Map<string, { path: string; type: string }>()
  walkXml(await zip.text('xl/_rels/workbook.xml.rels'), {
    open(name, attributes) {
      if (name !== 'Relationship') return
      const target = attributes.Target ?? ''
      targets.set(attributes.Id, {
        path: target.startsWith('/') ? target.slice(1) : `xl/${target}`,
        type: (attributes.Type ?? '').split('/').pop() ?? '',
      })
    },
    close() {},
    text() {},
  })

  let date1904 = false
  const listed: { name: string; hidden: boolean; path: string }[] = []
  walkXml(await zip.text('xl/workbook.xml'), {
    open(name, attributes) {
      if (name === 'workbookPr') date1904 = attributes.date1904 === '1' || attributes.date1904 === 'true'
      if (name !== 'sheet') return
      const id = Object.entries(attributes).find(([key]) => key.endsWith(':id'))?.[1]
      const target = id ? targets.get(id) : undefined
      // Chart and dialog sheets hold no cells.
      if (target?.type !== 'worksheet') return
      listed.push({
        name: attributes.name ?? '',
        hidden: attributes.state === 'hidden' || attributes.state === 'veryHidden',
        path: target.path,
      })
    },
    close() {},
    text() {},
  })
  if (listed.length === 0) throw new XlsxError('noSheet')

  const part = (type: string, fallback: string) => [...targets.values()].find((one) => one.type === type)?.path ?? fallback
  let shared: Promise<[string[], CellFormat[]]> | null = null
  const common = () => (shared ??= Promise.all([
    sharedStrings(zip, part('sharedStrings', 'xl/sharedStrings.xml')),
    cellFormats(zip, part('styles', 'xl/styles.xml')),
  ]))

  return {
    sheets: listed.map((sheet) => {
      let read: Promise<string[][]> | null = null
      return {
        name: sheet.name,
        hidden: sheet.hidden,
        rows: () => (read ??= common().then(async ([strings, formats]) =>
          sheetRows(await zip.text(sheet.path), strings, formats, date1904))),
      }
    }),
  }
}
