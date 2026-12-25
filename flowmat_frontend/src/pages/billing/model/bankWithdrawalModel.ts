import type { BankWithdrawalRowInput } from '../../../entities/billing/api/useBankWithdrawals'
import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'
import { suggestAllocations, type OpenInvoiceLike } from './paymentModel'
import {
  directionOf, findColumns, findTitle, isMinus, isNotATransaction, isNothing, unread, unsigned, type FieldNames,
} from './statementTable'
import { DEPOSITED, statementRows } from './statementColumns'
import type { StatementLine } from './reversals'

/**
 * The columns read from a bank statement for money that went out (docs/architecture/adr/ADR-095-bank-withdrawals.md), by the
 * header names Korean banks use; case, spaces, `_` and `-` are ignored. Where a file has several names for the payee, the first
 * of this list with something in it is taken. A line with no withdrawal amount (a deposit) is left out.
 */
type Field = 'paidOn' | 'amount' | 'payee' | 'memo' | 'single' | 'kind'

const COLUMNS: FieldNames<Field>[] = [
  { field: 'paidOn', known: ['paidOn', 'date', '거래일', '거래일자', '거래일시', '거래날짜', '출금일', '출금일자', '일자'],
    also: ['거래일시간', '거래년월일'] },
  { field: 'amount', known: ['withdrawal', '출금액', '출금', '출금금액', '출금액(원)', '찾으신금액', '찾으신금액(원)', '지급금액'],
    also: ['지급'] },
  { field: 'payee', known: ['payee', '받는분', '받는사람', '수취인', '수취인명', '받는분통장표시', '상대계좌예금주', '예금주', '기재내용',
    '거래내용', '내용'], also: ['의뢰인/수취인', '보낸분/받는분', '상대계좌예금주명', '거래기록사항'] },
  { field: 'memo', known: ['memo', '메모', '적요', '비고', '거래메모'], also: [], onlyKnown: true },
  { field: 'single', known: [], also: ['거래금액'] },
  { field: 'kind', known: [], also: ['구분', '입출금구분', '거래구분'] },
]

const has = (amount: 'amount' | 'single') => (header: string[]) => {
  const at = findColumns(header, COLUMNS, 'names')
  return at.paidOn.length > 0 && at.payee.length > 0 && at[amount].length > 0
}

export type WithdrawalCsvRead =
  | { ok: true; rows: BankWithdrawalRowInput[] }
  | { ok: false; error: 'empty' | 'noColumns' | 'noRows' | 'quoting'; detail?: string }

/** The statement's withdrawals, in file order; date, withdrawal amount and payee columns are needed. */
export function withdrawalRowsFromCsv(text: string): WithdrawalCsvRead {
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
  const at = findColumns(table.header, COLUMNS, 'names')
  const oneColumn = at.amount.length === 0
  const signed = oneColumn && table.data.some((cells) => isMinus(cells[at.single[0]] ?? ''))
  if (oneColumn && !signed && at.kind.length === 0) return { ok: false, error: 'noColumns' }
  const first = (cells: string[], columns: number[]) => columns.map((one) => (cells[one] ?? '').trim()).find(Boolean) ?? ''
  const read = table.data.flatMap((cells) => {
    const paidOn = first(cells, at.paidOn)
    const amount = first(cells, oneColumn ? at.single : at.amount)
    if (isNotATransaction(cells, paidOn) || isNothing(amount)) return []
    const direction = oneColumn ? directionOf(amount, first(cells, at.kind), signed) : null
    return direction?.way === 'in' ? [] : [{ cells, paidOn, amount, direction }]
  })
  // Many banks write every withdrawal with a minus. Where only some of those the column calls withdrawals have one, those are
  // taking money back and are left for a person.
  const said = read.filter((one) => one.direction?.said && !one.direction.undone)
  const mixed = said.some((one) => isMinus(one.amount)) && said.some((one) => !isMinus(one.amount))
  const rows: BankWithdrawalRowInput[] = read.map(({ cells, paidOn, amount, direction }) => {
    const unsure = direction != null && (direction.way === null || direction.undone || (direction.said && mixed && isMinus(amount)))
    return { paidOn, amount: direction == null ? amount : unsure ? unread(amount) : unsigned(amount),
      payee: first(cells, at.payee), memo: first(cells, at.memo), partnerId: null, allowDuplicate: false }
  })
  if (rows.length === 0) return { ok: false, error: 'noRows' }
  return { ok: true, rows }
}

/**
 * The file's money that came in, read with the withdrawals' own name and memo columns, to find payments that came back
 * (ADR-100). Nothing for a file the withdrawals cannot be read from.
 */
export function withdrawalOpposites(text: string): StatementLine[] {
  const parsed = statementRows(text)
  const table = findTitle(parsed, has('amount')) ?? findTitle(parsed, has('single'))
  if (!table) return []
  const at = findColumns(table.header, COLUMNS, 'names')
  const first = (cells: string[], columns: number[]) => columns.map((one) => (cells[one] ?? '').trim()).find(Boolean) ?? ''
  const oneColumn = at.amount.length === 0
  const came = oneColumn ? at.single : findColumns(table.header, [{ field: 'in', known: DEPOSITED, also: [] }], 'names').in
  const signed = oneColumn && table.data.some((cells) => isMinus(cells[at.single[0]] ?? ''))
  return table.data.flatMap((cells) => {
    const date = first(cells, at.paidOn)
    const amount = first(cells, came)
    if (isNotATransaction(cells, date) || isNothing(amount)) return []
    if (oneColumn) {
      const { way, undone } = directionOf(amount, first(cells, at.kind), signed)
      if (way !== 'in' || undone || isMinus(amount)) return []
    } else if (isMinus(amount)) return []
    return [{ date, amount: unsigned(amount), name: first(cells, at.payee), memo: first(cells, at.memo) }]
  })
}

export interface PlannedPayment {
  shares: { invoiceNumber: string; amount: number }[]
  /** What no invoice is left to take: money paid ahead. */
  left: number
}

/**
 * Where the picked withdrawals would go, in file order, each filling what the earlier ones left on the supplier's invoices that
 * fall due first, as the server records them (ADR-058 decision 5).
 */
export function planPayments(picked: { row: number; partnerId: string; amount: number }[],
  openOf: (partnerId: string) => (OpenInvoiceLike & { invoiceNumber: string })[]): Map<number, PlannedPayment> {
  const balances = new Map<string, number>()
  const planned = new Map<number, PlannedPayment>()
  for (const one of picked) {
    const open = openOf(one.partnerId).map((invoice) => ({ ...invoice, balance: balances.get(invoice.invoiceId) ?? invoice.balance }))
    const filled = suggestAllocations(open, one.amount)
    const shares = open.flatMap((invoice) => {
      const amount = Number(filled[invoice.invoiceId] || 0)
      balances.set(invoice.invoiceId, invoice.balance - amount)
      return amount > 0 ? [{ invoiceNumber: invoice.invoiceNumber, amount }] : []
    })
    planned.set(one.row, { shares, left: one.amount - shares.reduce((sum, share) => sum + share.amount, 0) })
  }
  return planned
}
