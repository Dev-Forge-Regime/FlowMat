import type { BankWithdrawalRowInput } from '../../../entities/billing/api/useBankWithdrawals'
import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'
import { suggestAllocations, type OpenInvoiceLike } from './paymentModel'

/**
 * The columns read from a bank statement for money that went out (docs/architecture/adr/ADR-095-bank-withdrawals.md), by the
 * header names Korean banks use; case, spaces, `_` and `-` are ignored. Where a file has several names for the payee, the first
 * of this list with something in it is taken. A line with no withdrawal amount (a deposit) is left out.
 */
const DATE = ['paidOn', 'date', '거래일', '거래일자', '거래일시', '거래날짜', '출금일', '출금일자', '일자']
const AMOUNT = ['withdrawal', '출금액', '출금', '출금금액', '출금액(원)', '찾으신금액', '찾으신금액(원)', '지급금액']
const PAYEE = ['payee', '받는분', '받는사람', '수취인', '수취인명', '받는분통장표시', '상대계좌예금주', '예금주', '기재내용', '거래내용', '내용']
const MEMO = ['memo', '메모', '적요', '비고', '거래메모']

const squash = (header: string) => header.trim().toLowerCase().replace(/[\s_-]+/g, '')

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
  const [header, ...data] = parsed
  if (!header) return { ok: false, error: 'empty' }
  const names = header.map(squash)
  const columns = (aliases: string[]) => aliases.map((alias) => names.indexOf(squash(alias))).filter((index) => index >= 0)
  const [dates, amounts, payees, memos] = [DATE, AMOUNT, PAYEE, MEMO].map(columns)
  if (!dates.length || !amounts.length || !payees.length) return { ok: false, error: 'noColumns' }
  const first = (cells: string[], at: number[]) => at.map((index) => (cells[index] ?? '').trim()).find(Boolean) ?? ''
  const rows: BankWithdrawalRowInput[] = []
  for (const cells of data) {
    const amount = first(cells, amounts)
    if (!amount || /^[0,.\s원]*$/.test(amount)) continue
    rows.push({ paidOn: first(cells, dates), amount, payee: first(cells, payees), memo: first(cells, memos), partnerId: null,
      allowDuplicate: false })
  }
  if (rows.length === 0) return { ok: false, error: 'noRows' }
  return { ok: true, rows }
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
