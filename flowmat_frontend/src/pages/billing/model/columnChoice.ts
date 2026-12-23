/**
 * The columns a person picked for a bank statement whose title row could not be read (ADR-098 decision 6). What is picked is
 * turned into a CSV under the readers' own column names, so totals, cancellations and signs are treated as for any file.
 *
 * The browser remembers only column numbers, under a hash of the title row: no name, amount or account is stored.
 */
import { tableCsv } from '../../../shared/lib/xlsx/tableCsv'
import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'
import { isMinus, isNotATransaction, isNothing, squash, unsigned } from './statementTable'

export type StatementSide = 'deposit' | 'withdrawal'

export interface ColumnChoice {
  date: number
  amount: number
  name: number
  /** -1 when the file has none. */
  memo: number
  /**
   * The column saying 입금 or 출금; {@link MINUS_IS_OUT} when the person said a minus sign says it; -1 when the amount column
   * is one way only. Nothing is worked out from the amounts themselves (ADR-098 decision 2).
   */
  kind: number
}

export interface Picked {
  /** The row of the file taken as the title row. */
  header: number
  columns: ColumnChoice
}

export const MINUS_IS_OUT = -2
const STORE = 'flowmat.statement-columns'
/** The same rows the title is looked for in. */
export const HEADER_CHOICES = 20

export function statementRows(text: string): string[][] {
  try {
    return parseCsv(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error instanceof CsvParseError) return []
    throw error
  }
}

/** FNV-1a: enough to tell title rows apart, and nothing to read back. */
function hash(text: string): string {
  let value = 0x811c9dc5
  for (let at = 0; at < text.length; at++) value = Math.imul(value ^ text.charCodeAt(at), 0x01000193) >>> 0
  return value.toString(16)
}

const shapeKey = (side: StatementSide, header: string[]) => `${side}:${header.length}:${hash(header.map(squash).join('\u0001'))}`

type Stored = Record<string, ColumnChoice>

function stored(): Stored {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Stored
  } catch {
    return {}
  }
}

function keep(next: Stored) {
  try {
    localStorage.setItem(STORE, JSON.stringify(next))
  } catch {
    // A browser that keeps nothing asks again next time.
  }
}

export function remember(side: StatementSide, rows: string[][], picked: Picked) {
  const { date, amount, name, memo, kind } = picked.columns
  keep({ ...stored(), [shapeKey(side, rows[picked.header])]: { date, amount, name, memo, kind } })
}

export function forget(side: StatementSide, rows: string[][], picked: Picked) {
  const next = stored()
  delete next[shapeKey(side, rows[picked.header])]
  keep(next)
}

/** Whether the picked columns hold dates and amounts: most rows with an amount have a date and a number there. */
export function fits(rows: string[][], { header, columns }: Picked): boolean {
  const width = Math.max(columns.date, columns.amount, columns.name, columns.memo, columns.kind)
  if (width >= rows[header].length) return false
  const paid = rows.slice(header + 1)
    .filter((cells) => !isNotATransaction(cells, cells[columns.date] ?? '') && !isNothing((cells[columns.amount] ?? '').trim()))
  const read = paid.filter((cells) => /\d{4}[-./]?\d{1,2}[-./]?\d{1,2}/.test(cells[columns.date] ?? '')
    && /^\s*[-−+]?\s*[₩]?\s*\d[\d,]*(\.0+)?\s*원?\s*$/.test(cells[columns.amount] ?? ''))
  return read.length > 0 && read.length * 2 > paid.length
}

export const written = (row: string[]) => row.some((cell) => cell.trim() !== '')

/** What was picked before for a title row like one of the file's, if the file still holds dates and amounts there. */
export function remembered(side: StatementSide, rows: string[][]): Picked | null {
  const all = stored()
  for (let header = 0; header < Math.min(rows.length, HEADER_CHOICES); header++) {
    // An empty title row would be like that of any file of its width.
    const columns = written(rows[header]) ? all[shapeKey(side, rows[header])] : undefined
    if (columns && fits(rows, { header, columns })) return { header, columns }
  }
  return null
}

/** The picked columns under the names the readers know. */
export function pickedCsv(side: StatementSide, rows: string[][], { header, columns }: Picked): string {
  let data = rows.slice(header + 1)
  if (columns.kind === MINUS_IS_OUT) {
    // This side's rows only, without the sign that said so.
    data = data.filter((cells) => isMinus(cells[columns.amount] ?? '') === (side === 'withdrawal'))
      .map((cells) => cells.map((cell, at) => (at === columns.amount ? unsigned(cell) : cell)))
  }
  const names = side === 'deposit'
    ? ['receivedOn', columns.kind >= 0 ? '거래금액' : 'amount', 'depositor', 'memo']
    : ['paidOn', columns.kind >= 0 ? '거래금액' : 'withdrawal', 'payee', 'memo']
  const at = [columns.date, columns.amount, columns.name, columns.memo]
  if (columns.kind >= 0) {
    names.push('구분')
    at.push(columns.kind)
  }
  return tableCsv([names, ...data.map((cells) => at.map((column) => (column >= 0 ? cells[column] ?? '' : '')))])
}
