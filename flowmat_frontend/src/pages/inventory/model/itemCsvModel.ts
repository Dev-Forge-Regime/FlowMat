import { t } from '../../../shared/i18n/t'
import type { ItemDto, ItemImportResultDto, ItemImportRowDto } from '../../../shared/types/api'
import { csvCell } from './ledgerModel'

/** The columns, in export order, and the header names accepted for each on import (case and spaces ignored). */
const COLUMNS: { field: keyof ItemImportRowDto; header: string; aliases: string[] }[] = [
  { field: 'itemCode', header: 'item_code', aliases: ['code'] },
  { field: 'itemName', header: 'item_name', aliases: ['name'] },
  { field: 'itemType', header: 'item_type', aliases: ['type'] },
  { field: 'resourceCategory', header: 'category', aliases: ['resource_category'] },
  { field: 'unitCode', header: 'unit', aliases: ['unit_code'] },
  { field: 'itemStatus', header: 'status', aliases: ['item_status'] },
  { field: 'lotTracked', header: 'lot_tracked', aliases: ['lot', 'lot_manage_yn'] },
  { field: 'safetyStockQty', header: 'safety_stock', aliases: ['safety_stock_qty'] },
  { field: 'leadTimeDays', header: 'lead_time_days', aliases: ['lead_time'] },
  { field: 'unitCost', header: 'unit_cost', aliases: ['cost'] },
  { field: 'itemGroup', header: 'group', aliases: ['item_group'] },
  { field: 'spec', header: 'spec', aliases: ['specification'] },
  { field: 'barcode', header: 'barcode', aliases: ['ean', 'upc'] },
  { field: 'sku', header: 'sku', aliases: [] },
  { field: 'storageCondition', header: 'storage', aliases: ['storage_condition'] },
  { field: 'description', header: 'description', aliases: ['item_desc', 'desc'] },
  { field: 'purchaseUnit', header: 'purchase_unit', aliases: ['pack_unit'] },
  { field: 'purchaseUnitQty', header: 'purchase_unit_qty', aliases: ['units_per_pack', 'pack_size'] },
]

export const ITEM_CSV_HEADER = COLUMNS.map((column) => column.header)

export class CsvParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CsvParseError'
  }
}

/**
 * Splits CSV text into rows of cells (RFC 4180): quoted cells may hold commas, line breaks and doubled quotes. A
 * leading byte order mark is dropped and blank lines are skipped. Malformed quoting is rejected instead of shifting
 * columns or merging rows silently.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let afterQuote = false
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') {
        quoted = false
        afterQuote = true
      } else {
        cell += char
      }
    } else {
      if (afterQuote && char !== ',' && char !== '\n' && char !== '\r') {
        throw new CsvParseError(t('A quoted cell must be followed by a comma or the end of its row.'))
      }
      if (char === '"') {
        if (cell !== '' || afterQuote) throw new CsvParseError(t('A quote may only start an empty CSV cell.'))
        quoted = true
      } else if (char === ',') {
        row.push(cell)
        cell = ''
        afterQuote = false
      } else if (char === '\n' || char === '\r') {
        if (char === '\r' && source[i + 1] === '\n') i++
        row.push(cell)
        if (row.some((value) => value.trim() !== '')) rows.push(row)
        row = []
        cell = ''
        afterQuote = false
      } else {
        if (afterQuote) throw new CsvParseError(t('Unexpected character after a quoted CSV cell.'))
        cell += char
      }
    }
  }
  if (quoted) throw new CsvParseError(t('A quoted CSV cell is not closed.'))
  row.push(cell)
  if (row.some((value) => value.trim() !== '')) rows.push(row)
  return rows
}

const normalise = (header: string) => header.trim().toLowerCase().replace(/[\s-]+/g, '_')

/**
 * The file's data rows as import rows, by header name. Unknown columns are ignored; item_code is required. Rows keep
 * their order, so the server's row numbers are the data rows counted from 1 (the file line is one more).
 */
export function rowsFromCsv(text: string): { ok: true; rows: ItemImportRowDto[]; ignored: string[] } | { ok: false; error: string } {
  let parsed: string[][]
  try {
    parsed = parseCsv(text)
  } catch (error) {
    if (error instanceof CsvParseError) return { ok: false, error: error.message }
    throw error
  }
  const [header, ...data] = parsed
  if (!header) return { ok: false, error: t('The file is empty.') }
  const fields = header.map((name) => {
    const key = normalise(name)
    return COLUMNS.find((column) => column.header === key || column.aliases.includes(key))?.field ?? null
  })
  const duplicate = fields.find((field, index) => field !== null && fields.indexOf(field) !== index)
  if (duplicate) {
    return { ok: false, error: t('Use only one {column} column, including aliases.', { column: header[fields.indexOf(duplicate)].trim() }) }
  }
  if (!fields.includes('itemCode')) return { ok: false, error: t('The first line must name the columns, with an item_code column.') }
  if (data.length === 0) return { ok: false, error: t('The file has no items under its header.') }
  const rows = data.map((cells) => {
    const row: ItemImportRowDto = { itemCode: '' }
    fields.forEach((field, index) => {
      if (field) row[field] = (cells[index] ?? '').trim()
    })
    return row
  })
  const ignored = header.filter((_, index) => fields[index] === null)
  return { ok: true, rows, ignored }
}

/**
 * The checked rows, by number from 1, whose item would have no unit: a new one with the cell blank, or one that has none
 * yet and is given none. Without a unit nothing is converted, so 500 g of such an item counts as 500.
 */
export function rowsWithoutUnit(rows: ItemImportRowDto[], checked: ItemImportResultDto['rows'], items: ItemDto[]): number[] {
  const unitless = new Set(items.filter((item) => !item.unitId).map((item) => item.itemCode))
  return checked.filter(({ row, action }) => {
    const sent = rows[row - 1]
    return sent !== undefined && !sent.unitCode
      && (action === 'create' || ((action === 'update' || action === 'unchanged') && unitless.has(sent.itemCode)))
  }).map(({ row }) => row)
}

/** The items as CSV in the import's own columns, so an exported file can be edited and imported again. */
export function itemsCsv(items: ItemDto[], unitCode: (unitId: string) => string | undefined): string {
  const lines = items.map((item) =>
    [
      item.itemCode,
      item.itemName,
      item.itemType,
      item.resourceCategory,
      item.unitId ? (unitCode(item.unitId) ?? '') : '',
      item.itemStatus,
      item.lotManageYn === 'Y' ? 'Y' : 'N',
      item.safetyStockQty ?? '',
      item.leadTimeDays ?? '',
      item.unitCost ?? '',
      item.details?.itemGroup ?? '',
      item.details?.spec ?? '',
      item.details?.barcode ?? '',
      item.details?.sku ?? '',
      item.details?.storageCondition ?? '',
      item.details?.description ?? '',
      item.purchaseUnit ?? '',
      item.purchaseUnit ? (item.purchaseUnitQty ?? '') : '',
    ]
      .map(csvCell)
      .join(','),
  )
  return '\ufeff' + [ITEM_CSV_HEADER.join(','), ...lines].join('\r\n') + '\r\n'
}
