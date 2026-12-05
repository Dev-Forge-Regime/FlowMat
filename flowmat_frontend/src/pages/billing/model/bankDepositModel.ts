import type { BankDepositRowInput } from '../../../entities/billing/api/useBankDeposits'
import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'

type Field = 'receivedOn' | 'amount' | 'depositor' | 'memo'

/**
 * The columns read from a bank statement saved as CSV (docs/architecture/adr/ADR-073-bank-deposits.md decision 1), by the header
 * names Korean banks use. Case, spaces, `_` and `-` are ignored. A line with no deposit amount (a withdrawal) is left out.
 */
const COLUMNS: { field: Field; aliases: string[] }[] = [
  { field: 'receivedOn', aliases: ['receivedOn', 'date', '거래일', '거래일자', '거래일시', '거래날짜', '입금일', '입금일자', '일자'] },
  { field: 'amount', aliases: ['amount', 'deposit', '입금액', '입금', '입금금액', '맡기신금액', '맡기신금액(원)', '입금액(원)'] },
  { field: 'depositor', aliases: ['depositor', 'name', '입금자', '입금자명', '보낸분', '보낸사람', '의뢰인', '기재내용', '내용'] },
  { field: 'memo', aliases: ['memo', '메모', '적요', '비고', '거래메모'] },
]

const squash = (header: string) => header.trim().toLowerCase().replace(/[\s_-]+/g, '')

export type BankCsvRead =
  | { ok: true; rows: BankDepositRowInput[]; withdrawals: number }
  | { ok: false; error: 'empty' | 'noColumns' | 'noRows' | 'quoting'; detail?: string }

/** The statement's deposits, in file order; date, amount and depositor columns are needed. */
export function depositRowsFromCsv(text: string): BankCsvRead {
  let parsed: string[][]
  try {
    parsed = parseCsv(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error instanceof CsvParseError) return { ok: false, error: 'quoting', detail: error.message }
    throw error
  }
  const [header, ...data] = parsed
  if (!header) return { ok: false, error: 'empty' }
  const fields = header.map((name) => COLUMNS.find((column) => column.aliases.some((alias) => squash(alias) === squash(name)))?.field ?? null)
  if (!fields.includes('receivedOn') || !fields.includes('amount') || !fields.includes('depositor')) return { ok: false, error: 'noColumns' }
  let withdrawals = 0
  const rows: BankDepositRowInput[] = []
  for (const cells of data) {
    const row: BankDepositRowInput = { receivedOn: '', amount: '', depositor: '', memo: '', partnerId: null }
    fields.forEach((field, index) => { if (field) row[field] = (cells[index] ?? '').trim() })
    if (cells.every((cell) => !cell.trim())) continue
    if (!row.amount || /^[0,.\s원]*$/.test(row.amount)) { withdrawals++; continue }
    rows.push(row)
  }
  if (rows.length === 0) return { ok: false, error: 'noRows' }
  return { ok: true, rows, withdrawals }
}
