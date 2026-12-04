import type { SupplierCreditDto, SupplierPaymentInput } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { won } from './billingModel'

/** What is typed to use of each credit, by return id; text so a half-typed value stays as it is. */
export type CreditUses = Record<string, string>

/** Starts with all that is left of each credit that has any (ADR-068 decision 2). */
export function fullCredits(credits: SupplierCreditDto[]): CreditUses {
  return Object.fromEntries(credits.filter((one) => one.leftAmount > 0).map((one) => [one.returnId, String(one.leftAmount)]))
}

const WON = /^\d{1,15}$/

/**
 * The offset to record, or why not: each use whole won, more than 0 and at most what is left of its credit; the amount is their sum,
 * put on the supplier's invoices that fall due first. The server checks the same against the credits as they are then.
 */
export function offsetPayload(partnerId: string, paidOn: string, credits: SupplierCreditDto[], uses: CreditUses, requestId: string):
  { input: SupplierPaymentInput | null; error: string | null } {
  if (!partnerId) return { input: null, error: t('Choose a supplier.') }
  if (!paidOn) return { input: null, error: t('Give the date.') }
  const picked: { returnId: string; amount: number }[] = []
  for (const credit of credits) {
    const typed = (uses[credit.returnId] ?? '').replace(/,/g, '').trim()
    if (!typed) continue
    if (!WON.test(typed) || Number(typed) <= 0) {
      return { input: null, error: t('The credit on {number} is used in whole won, more than 0.', { number: credit.orderNumber }) }
    }
    if (Number(typed) > credit.leftAmount) {
      return { input: null, error: t('Only {left} is left of the credit on {number}.', { left: won(credit.leftAmount), number: credit.orderNumber }) }
    }
    picked.push({ returnId: credit.returnId, amount: Number(typed) })
  }
  if (picked.length === 0) return { input: null, error: t('Choose the credits to use.') }
  const amount = picked.reduce((sum, one) => sum + one.amount, 0)
  return { error: null, input: { partnerId, paidOn, amount, method: 'offset', reference: null, note: null, allocations: null, requestId,
    credits: picked } }
}
