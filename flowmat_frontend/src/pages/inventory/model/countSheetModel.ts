import { t } from '../../../shared/i18n/t'
import type { InventoryDto } from '../../../shared/types/api'
import { CsvParseError, parseCsv } from './itemCsvModel'
import { csvCell } from './ledgerModel'

/**
 * A count sheet for counting on paper or in a spreadsheet (docs/domain/stock-count.md "실사표"): one line per record
 * with an empty counted column. A blind sheet leaves out what is on hand so the count is not steered by it. A sheet of a
 * narrowed count says in its scope column what it was narrowed to.
 */
export function countSheetCsv(rows: InventoryDto[], itemLabel: (itemId: string) => string, blind: boolean, scope = ''): string {
  const header = ['inventory_id', 'item', 'lot', 'location', ...(scope ? ['scope'] : []), ...(blind ? [] : ['on_hand']), 'counted']
  const lines = rows.map((row) =>
    [row.inventoryId, itemLabel(row.itemId), row.lotNo, row.location, ...(scope ? [scope] : []), ...(blind ? [] : [row.quantity]), null].map(csvCell).join(','),
  )
  return '\ufeff' + [header.join(','), ...lines].join('\r\n') + '\r\n'
}

export type SheetResult =
  | { ok: true; entries: Record<string, string>; filled: number; unknown: number; scope?: string }
  | { ok: false; error: string }

/**
 * What a filled count sheet says was counted, by record. Lines with an empty counted cell are left out (not counted);
 * records that are not in the list any more are skipped and counted in {@code unknown}. The values are checked when the
 * count is applied, like typed ones. {@code scope} is what the sheet says it was narrowed to, absent when it was not.
 */
export function entriesFromSheet(text: string, known: Set<string>): SheetResult {
  let parsed: string[][]
  try {
    parsed = parseCsv(text)
  } catch (error) {
    if (error instanceof CsvParseError) return { ok: false, error: error.message }
    throw error
  }
  const [header, ...data] = parsed
  if (!header) return { ok: false, error: t('The file is empty.') }
  const names = header.map((name) => name.trim().toLowerCase())
  const duplicate = names.find((name, index) => (name === 'inventory_id' || name === 'counted') && names.indexOf(name) !== index)
  if (duplicate) return { ok: false, error: t('Use only one {column} column.', { column: duplicate }) }
  const idColumn = names.indexOf('inventory_id')
  const countedColumn = names.indexOf('counted')
  if (idColumn < 0 || countedColumn < 0) return { ok: false, error: t('The sheet needs inventory_id and counted columns.') }
  const scopeColumn = names.indexOf('scope')
  const scope = scopeColumn < 0 ? '' : data.map((cells) => (cells[scopeColumn] ?? '').trim()).find(Boolean) ?? ''
  const entries: Record<string, string> = {}
  let unknown = 0
  for (const cells of data) {
    const id = (cells[idColumn] ?? '').trim()
    const counted = (cells[countedColumn] ?? '').trim()
    if (!id || !counted) continue
    if (!known.has(id)) {
      unknown += 1
      continue
    }
    if (Object.prototype.hasOwnProperty.call(entries, id)) {
      return { ok: false, error: t('The sheet counts stock record {id} more than once. Keep one counted row per stock record.', { id }) }
    }
    entries[id] = counted
  }
  const filled = Object.keys(entries).length
  if (filled === 0) return { ok: false, error: unknown ? [t('None of the counted records are in the list.'), scope && sheetScopeText(scope)].filter(Boolean).join(' ') : t('No counted quantities in the sheet.') }
  return { ok: true, entries, filled, unknown, ...(scope && { scope }) }
}

export function sheetScopeText(scope: string): string {
  return t('The sheet was made for {scope}.', { scope })
}
