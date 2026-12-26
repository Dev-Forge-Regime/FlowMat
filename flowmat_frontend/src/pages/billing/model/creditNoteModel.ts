import type { AllowanceInput, AllowanceLineDto, CreditCandidateDto, CreditNoteDto, CreditNoteInput } from '../../../entities/billing/api/useCreditNotes'
import { t } from '../../../shared/i18n/t'
import { won } from './billingModel'
import { parseWon } from './paymentModel'

/** What an invoice's issued credit notes have not yet taken of its supply and its tax. */
export interface LeftToCredit {
  supply: number
  tax: number
}

export function leftToCredit(invoice: { supplyAmount: number; taxAmount: number }, notes: CreditNoteDto[]): LeftToCredit {
  const issued = notes.filter((one) => one.status === 'issued')
  return { supply: invoice.supplyAmount - issued.reduce((sum, one) => sum + one.supplyAmount, 0),
    tax: Math.max(invoice.taxAmount - issued.reduce((sum, one) => sum + one.taxAmount, 0), 0) }
}

/**
 * A credit note's tax, as the server works it out: the one that takes the last of the supply takes all the tax that is left, so
 * that no rounding stays owed; any other takes 10% down, at most that.
 */
function creditTax(taxType: string | null | undefined, supply: number, left: LeftToCredit | undefined): number {
  const tenth = taxType === 'taxable' ? Math.floor(supply * 0.1) : 0
  if (!left) return tenth
  return supply === left.supply ? left.tax : Math.min(tenth, left.tax)
}

/**
 * The credit note's amounts for the chosen returns, by the invoice's rules (ADR-070 decision 2): lines already whole won, tax 10%
 * down for a taxable invoice. The server works out the same.
 */
export function creditTotals(candidates: CreditCandidateDto[], chosen: string[], taxType: string | null | undefined,
  left?: LeftToCredit):
  { supply: number; tax: number; total: number } {
  const supply = candidates.filter((one) => chosen.includes(one.returnId)).reduce((sum, one) => sum + one.supplyAmount, 0)
  const tax = creditTax(taxType, supply, left)
  return { supply, tax, total: supply + tax }
}

/**
 * The credit note to send, or why not: returns chosen, a date, a reason, and no more than the invoice still owes unless payments
 * are released from it for the rest.
 */
export function creditNotePayload(invoiceId: string, chosen: string[], issueDate: string, reason: string, total: number, owed: number,
  requestId: string, releases: { paymentId: string; amount: number }[] = []): { input: CreditNoteInput | null; error: string | null } {
  if (chosen.length === 0) return { input: null, error: t('Choose the returns to credit.') }
  if (!issueDate) return { input: null, error: t('Give the date.') }
  if (!reason.trim()) return { input: null, error: t('Say why the invoice is reduced.') }
  if (total > owed && releases.length === 0) return { input: null, error: t('Only what is still owed can be credited; release a payment from the invoice first.') }
  return { error: null, input: { invoiceId, returnIds: chosen, issueDate, reason: reason.trim(), requestId,
    ...(releases.length > 0 ? { releases } : {}) } }
}

/**
 * A price reduction's amounts from what was typed against each line (ADR-094): the lines to send, the supply, tax and total, and why
 * it cannot be sent yet. An empty box leaves its line alone.
 */
export function allowanceEntry(lines: AllowanceLineDto[], typed: Record<string, string>, taxType: string | null | undefined,
  left?: LeftToCredit):
  { allowances: AllowanceInput[]; supply: number; tax: number; total: number; error: string | null } {
  const allowances: AllowanceInput[] = []
  let error: string | null = null
  for (const line of lines) {
    const value = (typed[line.invoiceLineId] ?? '').trim()
    if (!value) continue
    const amount = parseWon(value)
    if (amount == null || amount <= 0 || amount > line.leftSupply) {
      error ??= t('Line {n} takes whole won, more than 0 and at most {left}.', { n: line.lineNo, left: won(line.leftSupply) })
    } else {
      allowances.push({ invoiceLineId: line.invoiceLineId, supplyAmount: amount })
    }
  }
  const supply = allowances.reduce((sum, one) => sum + one.supplyAmount, 0)
  const tax = creditTax(taxType, supply, left)
  return { allowances, supply, tax, total: supply + tax,
    error: error ?? (allowances.length === 0 ? t('Enter an amount to take off a line.') : null) }
}

/** A rate as typed, in hundredths of a percent: more than 0, at most 100, two decimals. Null when it is not one. */
export function rateInHundredths(text: string): bigint | null {
  const found = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(text.trim())
  if (!found) return null
  const value = BigInt(found[1]) * 100n + BigInt((found[2] ?? '').padEnd(2, '0'))
  return value > 0n && value <= 10000n ? value : null
}

/**
 * One rate off a whole invoice as an amount per line (ADR-104), of what each line has left. The total is that rate of what is
 * left of all lines, cut to the won; each line first gets its own share cut to the won, and the won still missing go one each
 * to the lines that lost the largest part of a won, the earlier line first. So no line gets more than it has left. Lines that
 * come to 0 are left out. Null when the rate is not one. Worked in whole numbers, so large amounts lose nothing.
 */
export function spreadRate(lines: AllowanceLineDto[], rate: string): Record<string, string> | null {
  const hundredths = rateInHundredths(rate)
  if (hundredths === null) return null
  const open = lines.filter((line) => line.leftSupply > 0).map((line) => {
    const times = BigInt(Math.round(line.leftSupply)) * hundredths
    return { id: line.invoiceLineId, lineNo: line.lineNo, left: BigInt(Math.round(line.leftSupply)), share: times / 10000n,
      lost: times % 10000n }
  })
  const total = (open.reduce((sum, one) => sum + one.left, 0n) * hundredths) / 10000n
  let missing = total - open.reduce((sum, one) => sum + one.share, 0n)
  for (const one of [...open].sort((a, b) => (a.lost === b.lost ? a.lineNo - b.lineNo : a.lost > b.lost ? -1 : 1))) {
    if (missing <= 0n) break
    one.share += 1n
    missing -= 1n
  }
  return Object.fromEntries(open.filter((one) => one.share > 0n).map((one) => [one.id, one.share.toString()]))
}
