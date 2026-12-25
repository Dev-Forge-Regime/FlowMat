import type { PurchaseCandidateDto } from '../../../entities/billing/api/usePurchases'
import { t } from '../../../shared/i18n/t'
import { won } from './billingModel'

/** One receipt in a line: what, when, how much, and what went back or is to come again on its order line. */
export function receiptText(one: PurchaseCandidateDto): string {
  const unit = one.unitCode ?? ''
  const amount = (value: number) => `${value} ${unit}`.trim()
  return [
    one.orderNumber, one.itemCode, `${one.quantity} ${unit}`.trim(), one.receivedOn,
    one.supplyAmount == null ? t('no price on the order') : won(one.supplyAmount),
    one.returnedOnLine > 0 ? t('{quantity} returned on this line', { quantity: amount(one.returnedOnLine) }) : null,
    // Why a line shows twice: what was sent back to be replaced is received again (ADR-106).
    one.replacementOnLine > 0 ? t('{quantity} of it to be replaced', { quantity: amount(one.replacementOnLine) }) : null,
  ].filter(Boolean).join(' · ')
}
