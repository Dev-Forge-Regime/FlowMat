import type { SheetResultDto, ValueSheet } from '../../../entities/sales/api/useValueSheets'
import { t } from '../../../shared/i18n/t'
import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'
import { csvCell } from '../../inventory/model/ledgerModel'

interface Column {
  field: string
  header: string
  aliases: string[]
}

const ITEM: Column[] = [
  { field: 'itemCode', header: '품목코드', aliases: ['item_code', 'code', '품번', '우리품번', '제품코드', '자재코드', '상품코드'] },
  { field: 'itemName', header: '품목명', aliases: ['item_name', '품명', '제품명', '자재명', '상품명'] },
]
const CUSTOMER: Column[] = [
  { field: 'partnerCode', header: '고객코드', aliases: ['customer_code', 'partner_code', '거래처코드'] },
  { field: 'partnerName', header: '고객명', aliases: ['customer', 'customer_name', 'partner_name', '고객', '거래처', '거래처명', '매출처'] },
]

/**
 * Each sheet's columns in export order, with the other names read for them (docs/architecture/adr/ADR-127-price-sheets.md decision 1).
 * Case, spaces, `_` and `-` are ignored.
 */
const COLUMNS: Record<ValueSheet, Column[]> = {
  'sales-prices': [...CUSTOMER, ...ITEM,
    { field: 'unitPrice', header: '단가', aliases: ['unit_price', 'price', '판매단가', '고객단가', '공급단가'] },
    { field: 'note', header: '메모', aliases: ['note', 'memo', '비고'] }],
  'customer-item-codes': [...CUSTOMER, ...ITEM,
    { field: 'customerItemCode', header: '고객품번', aliases: ['customer_item_code', '고객품목코드', '거래처품번'] },
    { field: 'customerItemName', header: '고객품명', aliases: ['customer_item_name', '고객품목명', '거래처품명'] }],
  'supplier-items': [...ITEM,
    { field: 'partnerCode', header: '공급처코드', aliases: ['supplier_code', 'partner_code', '거래처코드', '매입처코드'] },
    { field: 'partnerName', header: '공급처명', aliases: ['supplier', 'supplier_name', 'partner_name', '공급처', '거래처', '거래처명', '매입처', '매입처명'] },
    { field: 'supplierItemCode', header: '공급처품번', aliases: ['supplier_item_code', '매입처품번', '공급처품목코드'] },
    { field: 'unitPrice', header: '단가', aliases: ['unit_price', 'price', '매입단가', '구매단가', '발주단가'] }],
}

const squash = (header: string) => header.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_-]+/g, '')

export type SheetRow = Record<string, string>
export type SheetRead =
  | { ok: true; rows: SheetRow[]; ignored: string[] }
  | { ok: false; error: 'empty' | 'noKey' | 'noValue' | 'noRows' | 'duplicate' | 'quoting'; column?: string; detail?: string }

/** The sheet's rows in file order; an item column and one value to set are needed. Rows with nothing in them are passed over. */
export function valueRowsFromCsv(sheet: ValueSheet, text: string): SheetRead {
  let parsed: string[][]
  try {
    parsed = parseCsv(text)
  } catch (error) {
    if (error instanceof CsvParseError) return { ok: false, error: 'quoting', detail: error.message }
    throw error
  }
  const [header, ...data] = parsed
  if (!header) return { ok: false, error: 'empty' }
  const fields = header.map((name) => COLUMNS[sheet].find((column) => [column.header, ...column.aliases].some((one) => squash(one) === squash(name)))?.field ?? null)
  const twice = fields.findIndex((field, at) => field !== null && fields.indexOf(field) !== at)
  if (twice >= 0) return { ok: false, error: 'duplicate', column: header[twice].trim() }
  const has = (...wanted: string[]) => wanted.some((one) => fields.includes(one))
  if (!has('itemCode') || (sheet !== 'supplier-items' && !has('partnerCode', 'partnerName'))) return { ok: false, error: 'noKey' }
  const values = sheet === 'sales-prices' ? ['unitPrice', 'note'] : sheet === 'customer-item-codes' ? ['customerItemCode', 'customerItemName']
    : ['partnerCode', 'partnerName', 'supplierItemCode', 'unitPrice']
  if (!has(...values)) return { ok: false, error: 'noValue' }
  if (data.length === 0) return { ok: false, error: 'noRows' }
  return {
    ok: true,
    rows: data.map((cells) => Object.fromEntries(fields.flatMap((field, at) =>
      // The export keeps text that would open as a formula as text with an apostrophe (csvCell); reading it back takes it off.
      field ? [[field, (cells[at] ?? '').trim().replace(/^'(?=[=+\-@])/, '')]] : []))),
    ignored: header.filter((_, at) => fields[at] === null).map((name) => name.trim()).filter(Boolean),
  }
}

/** The values as CSV in the sheet's own columns, so that the file sent up again changes nothing. */
export function valueSheetCsv(sheet: ValueSheet, rows: Record<string, string | number | null | undefined>[]): string {
  const columns = COLUMNS[sheet]
  return '\uFEFF' + [columns.map((one) => one.header), ...rows.map((row) => columns.map((one) => row[one.field]))]
    .map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function sheetProblem(read: Exclude<SheetRead, { ok: true }>, sheet: ValueSheet): string {
  switch (read.error) {
    case 'empty': return t('The file is empty.')
    case 'noKey': return sheet === 'supplier-items' ? t('The first line must name the columns, the item code among them.')
      : t('The first line must name the columns, the customer and the item code among them.')
    case 'noValue': return t('None of the columns holds a value to save.')
    case 'noRows': return t('The file has nothing under its first line.')
    case 'duplicate': return t('Use only one {column} column, including other names for it.', { column: read.column ?? '' })
    case 'quoting': return t('The file is not valid CSV: {detail}', { detail: read.detail ?? '' })
  }
}

export function sheetFieldText(field: string): string {
  switch (field) {
    case 'unitPrice': return t('Unit price')
    case 'note': return t('Note')
    case 'customerItemCode': return t("Customer's code")
    case 'customerItemName': return t("Customer's name for it")
    case 'supplier': return t('Supplier')
    case 'supplierItemCode': return t('Their code')
    default: return field
  }
}

export function sheetOutcomeText(outcome: SheetResultDto['rows'][number]['outcome'], dryRun: boolean): string {
  switch (outcome) {
    case 'added': return dryRun ? t('New') : t('Added')
    case 'changed': return dryRun ? t('Will change') : t('Changed')
    case 'same': return t('Same')
    case 'refused': return dryRun ? t('Cannot be saved') : t('Not saved')
  }
}

/** The rows that do something, those refused first; the same ones are only counted. */
export function sheetShown(rows: SheetResultDto['rows']): SheetResultDto['rows'] {
  const order = { refused: 0, changed: 1, added: 2, same: 3 }
  return rows.filter((row) => row.outcome !== 'same').sort((a, b) => order[a.outcome] - order[b.outcome] || a.line - b.line)
}

/** What was looked at and would be saved, each row with its number and the version it was looked at with. */
export function looked(rows: SheetRow[], look: SheetResultDto): (Record<string, string | number | null>)[] {
  return look.rows.filter((row) => row.outcome === 'added' || row.outcome === 'changed')
    .map((row) => ({ ...rows[row.line - 2], line: row.line, version: row.version }))
}
