import type { PurchaseCreditLineDto, PurchaseCreditNoteInput } from '../../../entities/billing/api/usePurchaseCredits'
import type { SupplierCreditDto } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'

/** Whole won as typed, commas allowed; null when empty, undefined when it is not more than 0 and at most `max`. */
export function typedWon(text: string, max: number): number | null | undefined {
  const plain = text.replace(/,/g, '').trim()
  if (!plain) return null
  if (!/^\d{1,16}$/.test(plain)) return undefined
  const value = Number(plain)
  return value > 0 && value <= max ? value : undefined
}

/** The lines with an amount typed; `invalid` is the first line whose text is not an amount it can give. */
export function creditEntry(rows: PurchaseCreditLineDto[], typed: Record<string, string>): {
  lines: PurchaseCreditNoteInput['lines']; invalid: PurchaseCreditLineDto | null
} {
  const lines: PurchaseCreditNoteInput['lines'] = []
  for (const row of rows) {
    const value = typedWon(typed[row.lineId] ?? '', row.leftAmount)
    if (value === undefined) return { lines: [], invalid: row }
    if (value !== null) lines.push({ invoiceLineId: row.lineId, supplyAmount: value })
  }
  return { lines, invalid: null }
}

/** What each chosen return credit gives, in the order listed: all it has left, until the credit note's total is used up. */
export function creditUses(credits: SupplierCreditDto[], chosen: string[], total: number): { returnId: string; amount: number }[] {
  let room = total
  const uses: { returnId: string; amount: number }[] = []
  for (const one of credits) {
    if (!chosen.includes(one.returnId)) continue
    const amount = Math.min(one.leftAmount, room)
    if (amount <= 0) continue
    uses.push({ returnId: one.returnId, amount })
    room -= amount
  }
  return uses
}

/**
 * A refusal that asks for `confirmSeparate` names the API's field; on the screen it is the box to tick. Translated messages name
 * the box already and are left as they are.
 */
export function namingTheBox(message: string): string {
  return message.replace('send confirmSeparate', `tick “${t('The return credit is for a different return')}”`)
}
