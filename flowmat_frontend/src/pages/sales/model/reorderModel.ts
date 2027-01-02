import type { PastPriceDto } from '../../../entities/sales/api/useSalesPrices'
import type { SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { EMPTY_LINE, type SalesLineForm, type SalesOrderForm } from './salesOrderModel'

/**
 * A new quote with an earlier order's customer, items and quantities (docs/architecture/adr/ADR-118-sales-reorder.md decision 1).
 * Its dates and the customer's order number belong to the earlier one; prices are left empty for the customer's list to fill.
 */
export function reorderForm(order: SalesOrderDto, today: string, customers: { partnerId: string }[] | null): SalesOrderForm {
  const sells = customers === null || customers.some((one) => one.partnerId === order.partnerId)
  return {
    partnerId: sells ? order.partnerId : '',
    customerReference: '',
    orderDate: today,
    dueDate: '',
    note: '',
    lines: order.lines.length ? order.lines.map((line) => ({ itemId: line.itemId, quantity: String(line.quantity), unitPrice: '',
      note: line.note ?? '' })) : [{ ...EMPTY_LINE }],
  }
}

export interface GoneItem {
  itemCode: string
  itemName: string
  /** Deleted, or there and no longer sold. */
  how: 'deleted' | 'stopped'
}

/** The earlier order's items that cannot be sold any more, by id; none until the project's items are read. */
export function goneItems(order: SalesOrderDto | null, items: { itemId: string; itemStatus?: string }[] | undefined): Map<string, GoneItem> {
  const gone = new Map<string, GoneItem>()
  if (!order || !items) return gone
  for (const line of order.lines) {
    const item = items.find((one) => one.itemId === line.itemId)
    if (item && (!item.itemStatus || item.itemStatus === 'active')) continue
    gone.set(line.itemId, { itemCode: line.itemCode, itemName: line.itemName, how: item ? 'stopped' : 'deleted' })
  }
  return gone
}

/** The first line, from 1, that still has such an item, or null. */
export function firstGoneLine(lines: SalesLineForm[], gone: Map<string, GoneItem>): number | null {
  const at = lines.findIndex((line) => gone.has(line.itemId))
  return at < 0 ? null : at + 1
}

/** What the customer paid for the item before, newest first, as the server answers it. */
export function pastPricesOf(prices: PastPriceDto[], itemId: string): PastPriceDto[] {
  return itemId ? prices.filter((one) => one.itemId === itemId) : []
}
