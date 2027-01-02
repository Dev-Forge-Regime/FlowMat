import type { PurchaseCostInput, PurchaseCostKind } from '../../../entities/purchasing/api/usePurchaseCosts'
import { t } from '../../../shared/i18n/t'

export interface PurchaseCostForm {
  kind: PurchaseCostKind
  vendorName: string
  incurredOn: string
  amount: string
  basis: 'value' | 'quantity'
  note: string
  receiptIds: string[]
}

export const COST_KINDS: PurchaseCostKind[] = ['freight', 'duty', 'customs', 'insurance', 'other']

/** All of the order's receipts bear it to begin with. */
export function emptyCostForm(today: string, receiptIds: string[]): PurchaseCostForm {
  return { kind: 'freight', vendorName: '', incurredOn: today, amount: '', basis: 'value', note: '', receiptIds }
}

export function costPayload(projectId: string, form: PurchaseCostForm, requestId: string): { input: PurchaseCostInput | null; error: string | null } {
  const amount = form.amount.trim().replace(/,/g, '')
  if (!form.vendorName.trim()) return { input: null, error: t('Say who charges it.') }
  if (!form.incurredOn) return { input: null, error: t('Give the date of the cost.') }
  if (!/^\d{1,12}$/.test(amount) || Number(amount) <= 0) return { input: null, error: t('The cost is whole won, more than 0.') }
  if (form.receiptIds.length === 0) return { input: null, error: t('Choose at least one receipt.') }
  return { input: { projectId, requestId, kind: form.kind, vendorName: form.vendorName.trim(), incurredOn: form.incurredOn,
    amount: Number(amount), basis: form.basis, note: form.note.trim() || null, receiptIds: form.receiptIds }, error: null }
}
