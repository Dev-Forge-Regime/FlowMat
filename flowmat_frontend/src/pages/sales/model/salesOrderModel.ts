import type { SalesOrderDto, SalesOrderInput, SalesOrderStatus } from '../../../entities/sales/api/useSalesOrders'
import { t } from '../../../shared/i18n/t'
import { localToday } from '../../../shared/lib/localDate'
import type { PastedLine } from '../../../shared/lib/pasteLines'

export interface SalesLineForm {
  itemId: string
  quantity: string
  unitPrice: string
  note: string
  /** The line's own day, when it has one (ADR-120). */
  dueDate?: string
  /** The price was filled from the customer's list and follows it (ADR-109). */
  listed?: boolean
}

/** A quote as typed; numbers stay text so a half-typed value is kept as it is. */
export interface SalesOrderForm {
  partnerId: string
  customerReference: string
  orderDate: string
  dueDate: string
  note: string
  lines: SalesLineForm[]
}

export const EMPTY_LINE: SalesLineForm = { itemId: '', quantity: '', unitPrice: '', note: '' }

/** The most lines the server takes on one order. */
export const MOST_LINES = 200

const isBlank = (line: SalesLineForm) => !line.itemId && !line.quantity.trim() && !line.unitPrice.trim() && !line.note.trim() && !line.dueDate

/** The lines something is typed on, in their order, and after them the ones read from a sheet; a blank price follows the list (ADR-109). */
export function withPasted(lines: SalesLineForm[], pasted: PastedLine[]): SalesLineForm[] {
  return [...lines.filter((line) => !isBlank(line)), ...pasted.map((one) => ({ ...EMPTY_LINE, itemId: one.item.itemId, quantity: one.quantity,
    unitPrice: one.unitPrice, ...(one.dueDate ? { dueDate: one.dueDate } : {}) }))]
}

export function emptySalesOrderForm(today: string): SalesOrderForm {
  return { partnerId: '', customerReference: '', orderDate: today, dueDate: '', note: '', lines: [{ ...EMPTY_LINE }] }
}

export function salesOrderForm(order: SalesOrderDto): SalesOrderForm {
  return {
    partnerId: order.partnerId,
    customerReference: order.customerReference ?? '',
    orderDate: order.orderDate,
    dueDate: order.dueDate ?? '',
    note: order.note ?? '',
    lines: order.lines.map((line) => ({ itemId: line.itemId, quantity: String(line.quantity), unitPrice: String(line.unitPrice),
      note: line.note ?? '', ...(line.dueDate ? { dueDate: line.dueDate } : {}) })),
  }
}

const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/

/** What the server is sent, or why not; the server checks the same and more (active customer and items). */
export function salesOrderPayload(form: SalesOrderForm): { input: SalesOrderInput | null; error: string | null } {
  if (!form.partnerId) return { input: null, error: t('Choose the customer.') }
  if (!form.orderDate) return { input: null, error: t('Give the order date.') }
  if (form.dueDate && form.dueDate < form.orderDate) return { input: null, error: t('The due date cannot be before the order date.') }
  const lines = form.lines.filter((line) => line.itemId || line.quantity.trim() || line.unitPrice.trim())
  if (lines.length === 0) return { input: null, error: t('Add at least one line.') }
  for (const [at, line] of lines.entries()) {
    const n = at + 1
    if (!line.itemId) return { input: null, error: t('Line {n}: choose an item.', { n }) }
    const quantity = line.quantity.trim()
    if (!DECIMAL.test(quantity) || Number(quantity) <= 0) {
      return { input: null, error: t('Line {n}: the quantity is more than 0, with at most four decimals.', { n }) }
    }
    if (!DECIMAL.test(line.unitPrice.trim())) {
      return { input: null, error: t('Line {n}: the unit price is 0 or more, with at most four decimals.', { n }) }
    }
    if (line.dueDate && line.dueDate < form.orderDate) {
      return { input: null, error: t('Line {n}: the due date cannot be before the order date.', { n }) }
    }
  }
  return {
    error: null,
    input: {
      partnerId: form.partnerId,
      customerReference: form.customerReference.trim() || null,
      orderDate: form.orderDate,
      dueDate: form.dueDate || null,
      note: form.note.trim() || null,
      lines: lines.map((line) => ({ itemId: line.itemId, quantity: Number(line.quantity.trim()), unitPrice: Number(line.unitPrice.trim()),
        note: line.note.trim() || null, ...(line.dueDate ? { dueDate: line.dueDate } : {}) })),
    },
  }
}

/** The value of a typed line, or null while it is not a number yet. */
export function lineValue(line: SalesLineForm): number | null {
  const quantity = Number(line.quantity)
  const price = Number(line.unitPrice)
  if (!line.quantity.trim() || !line.unitPrice.trim() || Number.isNaN(quantity) || Number.isNaN(price)) return null
  return Math.round(quantity * price * 10000) / 10000
}

export function formTotal(form: SalesOrderForm): number {
  return form.lines.reduce((sum, line) => sum + (lineValue(line) ?? 0), 0)
}

/** "Quote", "Confirmed", "Closed" or "Cancelled" in the current language. */
export function statusText(status: SalesOrderStatus): string {
  return status === 'quote' ? t('Quote') : status === 'confirmed' ? t('Confirmed') : status === 'closed' ? t('Closed') : t('Cancelled')
}

export { localToday } from '../../../shared/lib/localDate'

/**
 * How much of a line is still to make: ordered, less what has shipped and what its work orders that are not cancelled will make
 * (ADR-055 decision 1); never below 0.
 */
export function leftToMake(line: { quantity: number; shippedQuantity?: number;
  workOrders?: { status: string; targetQuantity: number | null }[] }): number {
  const planned = (line.workOrders ?? []).filter((order) => order.status !== 'cancelled')
    .reduce((sum, order) => sum + (order.targetQuantity ?? 0), 0)
  return Math.max(0, Math.round((line.quantity - (line.shippedQuantity ?? 0) - planned) * 10000) / 10000)
}

/** Whether the plan ends after the day the order is due, in the screen's time zone. */
export function endsLate(finishAt: string | null | undefined, dueDate: string | null): boolean {
  if (!finishAt || !dueDate) return false
  return localToday(new Date(finishAt)) > dueDate
}

/** The customer's own price for an item (ADR-072), as the form types it; null when the price list has none. */
export function listedPrice(prices: { itemId: string; unitPrice: number }[], itemId: string): string | null {
  const found = prices.find((one) => one.itemId === itemId)
  return found ? String(found.unitPrice) : null
}
