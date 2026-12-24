import type { BankDepositRowInput } from '../../../entities/billing/api/useBankDeposits'
import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'

import { directionOf, findColumns, findTitle, isMinus, isNotATransaction, isNothing, unread, unsigned, type FieldNames } from './statementTable'
import { WITHDRAWN, statementRows } from './statementColumns'
import type { StatementLine } from './reversals'

type Field = 'receivedOn' | 'amount' | 'depositor' | 'memo' | 'single' | 'kind'

/**
 * The columns read from a bank statement saved as CSV (docs/architecture/adr/ADR-073-bank-deposits.md decision 1, ADR-098), by
 * the header names Korean banks use. A line with no deposit amount (a withdrawal) is left out. `single` is one amount column
 * for both ways, with `kind` or a minus sign saying which.
 */
const COLUMNS: FieldNames<Field>[] = [
  { field: 'receivedOn', known: ['receivedOn', 'date', '거래일', '거래일자', '거래일시', '거래날짜', '입금일', '입금일자', '일자'],
    also: ['거래일시간', '거래년월일'] },
  { field: 'amount', known: ['amount', 'deposit', '입금액', '입금', '입금금액', '맡기신금액', '맡기신금액(원)', '입금액(원)'], also: [] },
  { field: 'depositor', known: ['depositor', 'name', '입금자', '입금자명', '보낸분', '보낸사람', '의뢰인', '기재내용', '내용'],
    also: ['의뢰인/수취인', '보낸분/받는분', '거래기록사항', '거래내용'] },
  { field: 'memo', known: ['memo', '메모', '적요', '비고', '거래메모'], also: [], onlyKnown: true },
  { field: 'single', known: [], also: ['거래금액'] },
  { field: 'kind', known: [], also: ['구분', '입출금구분', '거래구분'] },
]

export type BankCsvRead =
  | { ok: true; rows: BankDepositRowInput[]; withdrawals: number }
  | { ok: false; error: 'empty' | 'noColumns' | 'noRows' | 'quoting'; detail?: string }

const has = (amount: 'amount' | 'single') => (header: string[]) => {
  const at = findColumns(header, COLUMNS, 'file')
  return at.receivedOn.length > 0 && at.depositor.length > 0 && at[amount].length > 0
}

/** The statement's deposits, in file order; date, amount and depositor columns are needed. */
export function depositRowsFromCsv(text: string): BankCsvRead {
  let parsed: string[][]
  try {
    parsed = parseCsv(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error instanceof CsvParseError) return { ok: false, error: 'quoting', detail: error.message }
    throw error
  }
  if (parsed.length === 0) return { ok: false, error: 'empty' }
  // Columns of their own for each way are looked for first, so a title of two lines is not taken for one amount column.
  const table = findTitle(parsed, has('amount')) ?? findTitle(parsed, has('single'))
  if (!table) return { ok: false, error: 'noColumns' }
  const at = findColumns(table.header, COLUMNS, 'file')
  const oneColumn = at.amount.length === 0
  const signed = oneColumn && table.data.some((cells) => isMinus(cells[at.single[0]] ?? ''))
  // A file whose one amount column says neither way is not guessed at.
  if (oneColumn && !signed && at.kind.length === 0) return { ok: false, error: 'noColumns' }
  // Where a name stands for several columns, the last of them is read, as it always was.
  const last = (cells: string[], columns: number[]) => (columns.length ? (cells[columns[columns.length - 1]] ?? '').trim() : '')
  let withdrawals = 0
  const rows: BankDepositRowInput[] = []
  for (const cells of table.data) {
    const receivedOn = last(cells, at.receivedOn)
    if (isNotATransaction(cells, receivedOn)) continue
    let amount = last(cells, oneColumn ? at.single : at.amount)
    if (oneColumn && !isNothing(amount)) {
      const { way, undone } = directionOf(amount, last(cells, at.kind), signed)
      if (way === 'out') { withdrawals++; continue }
      // Shown with its amount unread, for a person to see: a row that says neither way, a cancellation, or money the column
      // calls a deposit and the sign takes back.
      amount = way === 'in' && !undone && !isMinus(amount) ? unsigned(amount) : unread(amount)
    }
    if (isNothing(amount)) { withdrawals++; continue }
    rows.push({ receivedOn, amount, depositor: last(cells, at.depositor), memo: last(cells, at.memo), partnerId: null })
  }
  if (rows.length === 0) return { ok: false, error: 'noRows' }
  return { ok: true, rows, withdrawals }
}

/**
 * The file's money that went out, read with the deposits' own name and memo columns, to find deposits that came back
 * (ADR-100). Nothing for a file the deposits cannot be read from.
 */
export function depositOpposites(text: string): StatementLine[] {
  const parsed = statementRows(text)
  const table = findTitle(parsed, has('amount')) ?? findTitle(parsed, has('single'))
  if (!table) return []
  const at = findColumns(table.header, COLUMNS, 'file')
  const last = (cells: string[], columns: number[]) => (columns.length ? (cells[columns[columns.length - 1]] ?? '').trim() : '')
  const oneColumn = at.amount.length === 0
  const out = oneColumn ? at.single : findColumns(table.header, [{ field: 'out', known: WITHDRAWN, also: ['지급'] }], 'names').out
  const signed = oneColumn && table.data.some((cells) => isMinus(cells[at.single[0]] ?? ''))
  return table.data.flatMap((cells) => {
    const date = last(cells, at.receivedOn)
    const amount = last(cells, out)
    if (isNotATransaction(cells, date) || isNothing(amount)) return []
    if (oneColumn) {
      const { way, undone } = directionOf(amount, last(cells, at.kind), signed)
      if (way !== 'out' || undone) return []
    } else if (isMinus(amount)) return []
    return [{ date, amount: unsigned(amount), name: last(cells, at.depositor), memo: last(cells, at.memo) }]
  })
}
