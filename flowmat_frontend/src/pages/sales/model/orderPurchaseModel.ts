import type { OrderNeedDto, OrderPurchaseInput } from '../../../entities/sales/api/useOrderPurchases'
import { t } from '../../../shared/i18n/t'

export interface BuyLineForm {
  chosen: boolean
  quantity: string
  supplierId: string
}

/** By item. */
export type BuyForm = Record<string, BuyLineForm>

/**
 * What is short, from the usual supplier. An item with no usual supplier is not chosen for the person: it may be one the
 * project makes.
 */
export function suggestedBuys(items: OrderNeedDto[]): BuyForm {
  return Object.fromEntries(items.map((item) => [item.itemId, {
    chosen: item.toBuy > 0 && Boolean(item.supplierId),
    quantity: item.toBuy > 0 ? String(item.toBuy) : '',
    supplierId: item.supplierId ?? '',
  }]))
}

const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/

export function buyPayload(items: OrderNeedDto[], form: BuyForm, seen: number, requestId: string):
  { input: OrderPurchaseInput | null; error: string | null } {
  const chosen = items.filter((item) => form[item.itemId]?.chosen)
  if (chosen.length === 0) return { input: null, error: t('Choose at least one item to buy.') }
  const lines: OrderPurchaseInput['lines'] = []
  for (const item of chosen) {
    const typed = form[item.itemId]
    const quantity = typed.quantity.trim()
    if (!DECIMAL.test(quantity) || Number(quantity) <= 0) {
      return { input: null, error: t('{item}: the quantity is more than 0, with at most four decimals.', { item: item.itemCode }) }
    }
    if (!typed.supplierId) return { input: null, error: t('{item}: choose the supplier.', { item: item.itemCode }) }
    lines.push({ itemId: item.itemId, supplierId: typed.supplierId, quantity: Number(quantity) })
  }
  return { input: { requestId, seen, lines }, error: null }
}
