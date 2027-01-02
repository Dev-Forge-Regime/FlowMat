import { t } from '../i18n/t'

/** What a column of pasted cells can be; any other column is not used. */
export type PasteField = 'item' | 'quantity' | 'unitPrice' | 'dueDate'
export const PASTE_FIELDS: PasteField[] = ['item', 'quantity', 'unitPrice', 'dueDate']
export const PASTE_MOST = 500

/** One pasted row: its place in what was pasted, its cells, and the item picked where its code names more than one. */
export interface PasteRow {
  line: number
  cells: string[]
  itemId?: string
}

export interface PasteRead {
  /** The header's words, or null when the first line is a row like the others. */
  header: string[] | null
  /** What each column was read as. A column that could be two things is left null, for a person to say. */
  columns: (PasteField | null)[]
  rows: PasteRow[]
}

export interface PasteItem {
  itemId: string
  itemCode: string
  itemName: string
  active: boolean
}

export interface PasteContext {
  items: PasteItem[]
  /** What the chosen customer calls our items; empty when there are none or no customer yet. */
  customerCodes: { itemId: string; customerItemCode: string }[]
  /** Days with no year are the first such day from this one on (yyyy-mm-dd). */
  from: string
  /** Whether a day before `from` is refused, as the form would. */
  notBefore: boolean
  /** Items already on the form, where an item may be on one line only; null where it may be on several. */
  taken: ReadonlySet<string> | null
}

export interface PastedLine {
  line: number
  item: PasteItem
  /** As the form types them: 1200, or '' for no price. */
  quantity: string
  unitPrice: string
  dueDate: string
}

export type PasteChecked = { ok: true; found: PastedLine } | { ok: false; line: number; reason: string; choices: PasteItem[] }

const NAMES: Record<PasteField, string[]> = {
  item: ['품번', '품목코드', '품목번호', '제품코드', '제품번호', '자재코드', '자재번호', '상품코드', '고객품번', '우리품번', '코드', 'itemcode', 'item', 'code',
    'sku', 'partno', 'partnumber', 'customeritemcode'],
  quantity: ['수량', '주문수량', '발주수량', '수주수량', '요청수량', 'quantity', 'qty', 'orderqty'],
  unitPrice: ['단가', '판매단가', '구매단가', '매입단가', '공급단가', 'unitprice', 'price'],
  dueDate: ['납기', '납기일', '납기일자', '납기요청일', '납품일', '납품예정일', '입고예정일', '입고일', '희망납기', 'duedate', 'due', 'deliverydate', 'expecteddate', 'expected'],
}
/** Columns other sheets often have that make a line a header, though nothing is read from them. */
const OTHERS = ['품명', '품목명', '제품명', '규격', '단위', '금액', '공급가액', '세액', '합계', '비고', '메모', '번호', '순번', 'no', 'name', 'itemname', 'unit', 'amount',
  'total', 'note']

const squash = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\s_.\-()/]+/g, '')
const fieldNamed = (cell: string) => PASTE_FIELDS.find((field) => NAMES[field].includes(squash(cell))) ?? null

/** The cells as a sheet copies them: tabs between, and quotes around a cell that holds a tab or a line break. */
export function pastedCells(text: string): string[][] {
  const rows: string[][] = [[]]
  let at = 0
  const source = text.replace(/\r\n?/g, '\n')
  while (at <= source.length) {
    let cell: string
    // A quote that is never closed before a tab, a line break or the end is a letter of the cell, as in "3 inch.
    const quoted = source[at] === '"' ? /^"((?:[^"]|"")*)"(?=\t|\n|$)/.exec(source.slice(at)) : null
    if (quoted) {
      cell = quoted[1].replace(/""/g, '"')
      at += quoted[0].length
    } else {
      const end = source.slice(at).search(/[\t\n]/)
      cell = end < 0 ? source.slice(at) : source.slice(at, at + end)
      at += cell.length
    }
    rows[rows.length - 1].push(cell.trim())
    if (at >= source.length) break
    if (source[at] === '\n') rows.push([])
    at++
  }
  return rows
}

/** 1,200 or 1200.5 as 1200 or 1200.5; null when it is not plainly a number, such as 1,20 or 10 EA. */
export function pastedNumber(cell: string): string | null {
  const plain = cell.normalize('NFKC').trim().replace(/^[₩\\]\s*/, '').replace(/\s*원$/, '')
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(plain)) return null
  const [whole, part = ''] = plain.replace(/,/g, '').split('.')
  const digits = whole.replace(/^0+(?=\d)/, '')
  const rest = part.replace(/0+$/, '')
  return digits.length > 10 || rest.length > 4 ? null : rest ? `${digits}.${rest}` : digits
}

/** 2027-01-31, 2027.1.31, 2027/1/31, 20270131, 2027년 1월 31일, 1/31 and 1월 31일; null for anything else, such as 31/1 or 1/2/2027. */
export function pastedDay(cell: string, from: string): string | null {
  const plain = cell.normalize('NFKC').trim()
  const full = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*[.일]?$/.exec(plain) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(plain)
  if (full) return day(Number(full[1]), Number(full[2]), Number(full[3]))
  const short = /^(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(plain) ?? /^(\d{1,2})\s*월\s*(\d{1,2})\s*일$/.exec(plain)
  if (!short || !/^\d{4}-/.test(from)) return null
  const year = Number(from.slice(0, 4))
  const here = day(year, Number(short[1]), Number(short[2]))
  return here && here >= from ? here : day(year + 1, Number(short[1]), Number(short[2]))
}

function day(year: number, month: number, date: number): string | null {
  const made = new Date(Date.UTC(year, month - 1, date))
  return made.getUTCFullYear() === year && made.getUTCMonth() === month - 1 && made.getUTCDate() === date ? made.toISOString().slice(0, 10) : null
}

/**
 * The pasted rows and what each column is: by its name when the first line names them, else by what is in it. A column is only
 * taken for something when no other could be it; two columns of numbers are never told apart without names.
 */
export function readPaste(text: string, context: Pick<PasteContext, 'items' | 'customerCodes' | 'from'>):
  { ok: true; read: PasteRead } | { ok: false; error: 'oneColumn' | 'noRows' | 'tooMany' } {
  const all = pastedCells(text).map((cells, at) => ({ line: at + 1, cells })).filter((row) => row.cells.some(Boolean))
  if (all.length === 0) return { ok: false, error: 'noRows' }
  const width = Math.max(...all.map((row) => row.cells.length))
  if (width < 2) return { ok: false, error: 'oneColumn' }
  for (const row of all) while (row.cells.length < width) row.cells.push('')
  const codes = new Set([...context.items.map((one) => key(one.itemCode)), ...context.customerCodes.map((one) => key(one.customerItemCode))])
  const first = all[0].cells
  const named = first.map(fieldNamed)
  // A header names a column we read, and every word of it is a name: no code of ours, number or day among them.
  const isHeader = named.some(Boolean) && first.every((cell) => !codes.has(key(cell)) && pastedNumber(cell) === null && pastedDay(cell, context.from) === null)
    && first.filter((cell) => fieldNamed(cell) || OTHERS.includes(squash(cell))).length >= 2
  const rows = isHeader ? all.slice(1) : all
  if (rows.length === 0) return { ok: false, error: 'noRows' }
  if (rows.length > PASTE_MOST) return { ok: false, error: 'tooMany' }
  const columns: (PasteField | null)[] = isHeader ? named.map((field) => field && named.filter((one) => one === field).length === 1 ? field : null)
    : guessed(rows, width, codes, context.from)
  return { ok: true, read: { header: isHeader ? first : null, columns, rows } }
}

function guessed(rows: PasteRow[], width: number, codes: ReadonlySet<string>, from: string): (PasteField | null)[] {
  const could = Array.from({ length: width }, (_, at) => {
    const cells = rows.map((row) => row.cells[at]).filter(Boolean)
    return { item: cells.some((cell) => codes.has(key(cell))), number: cells.length > 0 && cells.every((cell) => pastedNumber(cell) !== null),
      day: cells.length > 0 && cells.every((cell) => pastedNumber(cell) === null && pastedDay(cell, from) !== null) }
  })
  const columns: (PasteField | null)[] = could.map(() => null)
  const only = (test: (one: (typeof could)[number], at: number) => boolean, field: PasteField) => {
    const fits = could.flatMap((one, at) => test(one, at) ? [at] : [])
    if (fits.length === 1 && columns[fits[0]] === null) columns[fits[0]] = field
  }
  only((one) => one.item, 'item')
  only((one) => one.day, 'dueDate')
  // While the item's column is not known, a column of numbers could be it.
  if (columns.includes('item')) only((one, at) => one.number && columns[at] !== 'item', 'quantity')
  return columns
}

const key = (code: string) => code.normalize('NFKC').trim().toLowerCase()

/** The columns with one said to be something else; what was that before is not used. */
export function withColumn(columns: (PasteField | null)[], at: number, field: PasteField | null): (PasteField | null)[] {
  return columns.map((one, index) => index === at ? field : field !== null && one === field ? null : one)
}

export function cellOf(row: PasteRow, columns: (PasteField | null)[], field: PasteField): string {
  const at = columns.indexOf(field)
  return at < 0 ? '' : row.cells[at] ?? ''
}

/** Each row as a line for the form, or the reason it is not one yet. Nothing is filled in that the row does not say. */
export function checkPaste(rows: PasteRow[], columns: (PasteField | null)[], context: PasteContext): PasteChecked[] {
  const byId = new Map(context.items.map((one) => [one.itemId, one]))
  const byCode = new Map<string, Set<string>>()
  const index = (code: string, itemId: string) => {
    if (!byId.has(itemId) || !key(code)) return
    byCode.set(key(code), (byCode.get(key(code)) ?? new Set()).add(itemId))
  }
  context.items.forEach((one) => index(one.itemCode, one.itemId))
  context.customerCodes.forEach((one) => index(one.customerItemCode, one.itemId))
  const taken = context.taken && new Set(context.taken)
  return rows.map((row) => {
    const no = (reason: string, choices: PasteItem[] = []): PasteChecked => ({ ok: false, line: row.line, reason, choices })
    const code = cellOf(row, columns, 'item')
    if (!code) return no(t('There is no item code.'))
    const named = [...byCode.get(key(code)) ?? []].map((id) => byId.get(id)!)
    if (named.length === 0) return no(t('No item has the code {code}.', { code }))
    if (named.length > 1 && !named.some((one) => one.itemId === row.itemId)) {
      return no(t('{code} is the code of {count} items. Choose which.', { code, count: named.length }), named)
    }
    const item = named.length > 1 ? byId.get(row.itemId!)! : named[0]
    const choices = named.length > 1 ? named : []
    if (!item.active) return no(t('{item} is switched off.', { item: `${item.itemCode} · ${item.itemName}` }), choices)
    const typedQuantity = cellOf(row, columns, 'quantity')
    const quantity = pastedNumber(typedQuantity)
    if (!typedQuantity) return no(t('There is no quantity.'), choices)
    if (quantity === null || Number(quantity) <= 0) {
      return no(t('{typed} is not a quantity: more than 0, with at most four decimals.', { typed: typedQuantity }), choices)
    }
    const typedPrice = cellOf(row, columns, 'unitPrice')
    const unitPrice = typedPrice ? pastedNumber(typedPrice) : ''
    if (unitPrice === null) return no(t('{typed} is not a price: 0 or more, with at most four decimals.', { typed: typedPrice }), choices)
    const typedDay = cellOf(row, columns, 'dueDate')
    const dueDate = typedDay ? pastedDay(typedDay, context.from) : ''
    if (dueDate === null) return no(t('{typed} is not a day read here. Write it like 2027-01-31 or 1/31.', { typed: typedDay }), choices)
    if (dueDate && context.notBefore && dueDate < context.from) return no(t('{date} is before the order date.', { date: dueDate }), choices)
    if (taken?.has(item.itemId)) return no(t('{item} is on another line already; combine them.', { item: item.itemCode }), choices)
    taken?.add(item.itemId)
    return { ok: true, found: { line: row.line, item, quantity, unitPrice, dueDate } }
  })
}
