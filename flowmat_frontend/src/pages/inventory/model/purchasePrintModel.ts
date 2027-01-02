import type { PurchaseOrderDto, PurchaseOrderLineDto } from '../../../entities/purchasing/api/usePurchaseOrders'
import { quoteAmounts, type QuoteAmounts, type QuoteTaxType } from '../../sales/model/quoteModel'

export interface PurchasePrint {
  lines: { line: PurchaseOrderLineDto; theirCode: string | null; expectedDate: string | null }[]
  /** A "Their code" column is shown when any line has one. */
  coded: boolean
  /** A column of days is shown when a line arrives on another day than the order. */
  dated: boolean
  /** Of the priced lines only. */
  amounts: QuoteAmounts
  unpriced: number
  /** The order or a line has a note, which is the buyer's own and is printed only when asked. */
  noted: boolean
}

/**
 * What a supplier's copy of a purchase order shows (docs/architecture/adr/ADR-116-purchase-order-print.md). A line's code is the
 * one kept as it was ordered; where none was kept, the usual supplier's code now (PO32, PO45).
 */
export function purchasePrint(order: PurchaseOrderDto, codes: Map<string, string>, taxType: QuoteTaxType): PurchasePrint {
  const lines = order.lines.map((line) => ({ line, theirCode: line.supplierItemCode ?? codes.get(line.itemId) ?? null,
    expectedDate: line.expectedDate ?? order.expectedDate }))
  const priced = order.lines.flatMap(({ lineId, quantity, unitPrice }) => (unitPrice == null ? [] : [{ lineId, quantity, unitPrice }]))
  return {
    lines,
    coded: lines.some((one) => one.theirCode !== null),
    dated: lines.some((one) => one.expectedDate !== order.expectedDate),
    amounts: quoteAmounts({ lines: priced }, taxType),
    unpriced: order.lines.length - priced.length,
    noted: Boolean(order.note) || order.lines.some((line) => Boolean(line.note)),
  }
}
