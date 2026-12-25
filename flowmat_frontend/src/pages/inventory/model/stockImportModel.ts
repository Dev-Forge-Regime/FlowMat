import { t } from '../../../shared/i18n/t'
import type { StockImportRowDto } from '../../../shared/types/api'
import { CsvParseError, parseCsv } from './itemCsvModel'

const COLUMNS: Record<string, keyof StockImportRowDto> = {
  item_code: 'itemCode',
  code: 'itemCode',
  location: 'location',
  place: 'location',
  lot_no: 'lotNo',
  lot: 'lotNo',
  quantity: 'quantity',
  qty: 'quantity',
  expiry_date: 'expiryDate',
  expiry: 'expiryDate',
  packs: 'packs',
  bags: 'packs',
  purchase_units: 'packs',
}

export const STOCK_CSV_TEMPLATE = '\ufeffitem_code,location,lot_no,quantity,expiry_date\r\n'

/**
 * Stock rows from CSV text by column name; item_code is required, with quantity or packs (the item's purchase units),
 * the rest optional.
 */
export function stockRowsFromCsv(text: string): { ok: true; rows: StockImportRowDto[] } | { ok: false; error: string } {
  let parsed: string[][]
  try {
    parsed = parseCsv(text)
  } catch (error) {
    if (error instanceof CsvParseError) return { ok: false, error: error.message }
    throw error
  }
  const [header, ...data] = parsed
  if (!header) return { ok: false, error: t('The file is empty.') }
  const fields = header.map((name) => COLUMNS[name.trim().toLowerCase().replace(/[\s-]+/g, '_')] ?? null)
  const duplicate = fields.find((field, index) => field !== null && fields.indexOf(field) !== index)
  if (duplicate) {
    return { ok: false, error: t('Use only one {column} column, including aliases.', { column: header[fields.indexOf(duplicate)].trim() }) }
  }
  if (!fields.includes('itemCode')) return { ok: false, error: t('The first line must name the columns, with an item_code column.') }
  if (!fields.includes('quantity') && !fields.includes('packs')) {
    return { ok: false, error: t('The first line must name the columns, with a quantity or packs column.') }
  }
  if (data.length === 0) return { ok: false, error: t('The file has no stock rows under its header.') }
  return {
    ok: true,
    rows: data.map((cells) => {
      const row: StockImportRowDto = { itemCode: '' }
      fields.forEach((field, index) => {
        if (field) row[field] = (cells[index] ?? '').trim()
      })
      return row
    }),
  }
}

/** The stock receipt's name on the stock tab; the import guide names it with the same words, in either language. */
export const stockImportTitle = () => t('Receive stock from a spreadsheet')
