import type { TaxType } from '../../../entities/billing/api/useBilling'
import type { PurchaseCandidateDto, PurchaseInvoiceInput } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { invoiceTotals } from './billingModel'
import { parseWon } from './paymentModel'

/** The purchase invoice form as typed (docs/architecture/adr/ADR-058-purchase-invoices.md decision 4). */
export interface PurchaseForm {
  partnerId: string
  receiptIds: string[]
  issueDate: string
  taxType: TaxType
  supplierInvoiceNumber: string
  supplierTotal: string
  note: string
}

/** The chosen receipts' amounts in whole won, as the server works them out. */
export function purchaseTotals(candidates: PurchaseCandidateDto[], receiptIds: string[], taxType: TaxType) {
  return invoiceTotals(candidates.filter((one) => receiptIds.includes(one.receiptId)).map((one) => one.supplyAmount ?? 0), taxType)
}

/** What the server is sent, or why not; the supplier's total, when typed, must be what the receipts work out to. */
export function purchasePayload(form: PurchaseForm, candidates: PurchaseCandidateDto[], requestId: string):
  { input: PurchaseInvoiceInput | null; error: string | null } {
  if (!form.partnerId) return { input: null, error: t('Choose a supplier.') }
  if (form.receiptIds.length === 0) return { input: null, error: t('Choose at least one receipt.') }
  if (!form.issueDate) return { input: null, error: t('Give the date on the supplier\'s invoice.') }
  let supplierTotal: number | null = null
  if (form.supplierTotal.trim()) {
    supplierTotal = parseWon(form.supplierTotal)
    if (supplierTotal == null) return { input: null, error: t('The supplier\'s total is whole won.') }
    const { total } = purchaseTotals(candidates, form.receiptIds, form.taxType)
    if (supplierTotal !== total) {
      return { input: null, error: t('The supplier\'s total {given} is not the {total} the receipts work out to.',
        { given: supplierTotal.toLocaleString('en-US'), total: total.toLocaleString('en-US') }) }
    }
  }
  const blank = (value: string) => value.trim() || null
  return { error: null, input: { partnerId: form.partnerId, receiptIds: form.receiptIds, issueDate: form.issueDate, taxType: form.taxType,
    supplierInvoiceNumber: blank(form.supplierInvoiceNumber), supplierTotal, note: blank(form.note), requestId } }
}
