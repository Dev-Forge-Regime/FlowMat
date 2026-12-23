import type { CreditCandidateDto, CreditNoteInput } from '../../../entities/billing/api/useCreditNotes'
import { t } from '../../../shared/i18n/t'

/**
 * The credit note's amounts for the chosen returns, by the invoice's rules (ADR-070 decision 2): lines already whole won, tax 10%
 * down for a taxable invoice. The server works out the same.
 */
export function creditTotals(candidates: CreditCandidateDto[], chosen: string[], taxType: string | null | undefined):
  { supply: number; tax: number; total: number } {
  const supply = candidates.filter((one) => chosen.includes(one.returnId)).reduce((sum, one) => sum + one.supplyAmount, 0)
  const tax = taxType === 'taxable' ? Math.floor(supply * 0.1) : 0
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
