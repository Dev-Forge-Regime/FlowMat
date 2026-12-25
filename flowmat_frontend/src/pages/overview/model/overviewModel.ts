import type { ReceivableDto, SalesInvoiceDto } from '../../../entities/billing/api/useBilling'
import type { PayableDto, PurchaseInvoiceDto } from '../../../entities/billing/api/usePurchases'
import type { OpportunityDto } from '../../../entities/crm/api/useCrm'
import type { SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { compareDocumentNumbers } from '../../../shared/lib/documentNumber'
import type { InventoryDto, ItemDto, ReorderLineDto, WorkOrderDto } from '../../../shared/types/api'

/** The last `count` months ending with today's, as yyyy-mm, oldest first. */
export function lastMonths(today: string, count: number): string[] {
  const [year, month] = today.split('-').map(Number)
  return Array.from({ length: count }, (_, at) => {
    const offset = month - 1 - (count - 1 - at)
    const y = year + Math.floor(offset / 12)
    const m = ((offset % 12) + 12) % 12 + 1
    return `${y}-${String(m).padStart(2, '0')}`
  })
}

export interface MonthTotal {
  month: string
  sales: number
  purchases: number
}

/** The rows of one customer or supplier, by its identifier; every row when none is chosen. */
export function forPartner<T extends { partnerId: string }>(rows: T[], partnerId: string): T[] {
  return partnerId ? rows.filter((one) => one.partnerId === partnerId) : rows
}

function supplyOf(rows: (SalesInvoiceDto | PurchaseInvoiceDto)[], within: (issueDate: string) => boolean): number {
  return rows.filter((one) => one.status !== 'cancelled' && within(one.issueDate)).reduce((sum, one) => sum + one.supplyAmount, 0)
}

/**
 * Supply amounts of issued sales invoices and recorded purchase invoices by month of issue; cancelled ones do not count. With a
 * partner, only that customer's or supplier's invoices.
 */
export function monthlyTotals(sales: SalesInvoiceDto[], purchases: PurchaseInvoiceDto[], months: string[], partnerId = ''): MonthTotal[] {
  const ours = forPartner(sales, partnerId)
  const theirs = forPartner(purchases, partnerId)
  return months.map((month) => ({
    month,
    sales: supplyOf(ours, (issueDate) => issueDate.startsWith(month)),
    purchases: supplyOf(theirs, (issueDate) => issueDate.startsWith(month)),
  }))
}

/** Sales and purchases issued from `from` to `to`, both days included (yyyy-mm-dd), for one partner or all. */
export function periodTotals(sales: SalesInvoiceDto[], purchases: PurchaseInvoiceDto[], from: string, to: string, partnerId = ''):
  { sales: number; purchases: number } {
  const within = (issueDate: string) => issueDate >= from && issueDate <= to
  return { sales: supplyOf(forPartner(sales, partnerId), within), purchases: supplyOf(forPartner(purchases, partnerId), within) }
}

export interface PartnerChoice {
  partnerId: string
  partnerName: string
  customer: boolean
  supplier: boolean
}

/**
 * The customers and suppliers the overview has figures for, by identifier, named as their latest row names them: those on a sales
 * or purchase invoice or owing or owed money. A partner both sold to and bought from is one choice.
 */
export function partnerChoices(customers: { partnerId: string; partnerName: string }[],
  suppliers: { partnerId: string; partnerName: string }[]): PartnerChoice[] {
  const byId = new Map<string, PartnerChoice>()
  const add = (row: { partnerId: string; partnerName: string }, side: 'customer' | 'supplier') => {
    if (!row.partnerId) return
    const known = byId.get(row.partnerId) ?? { partnerId: row.partnerId, partnerName: row.partnerName, customer: false, supplier: false }
    byId.set(row.partnerId, { ...known, partnerName: row.partnerName || known.partnerName, [side]: true })
  }
  customers.forEach((row) => add(row, 'customer'))
  suppliers.forEach((row) => add(row, 'supplier'))
  return [...byId.values()].sort((a, b) => a.partnerName.localeCompare(b.partnerName) || a.partnerId.localeCompare(b.partnerId))
}

/** The first day of today's month (yyyy-mm-dd). */
export function monthStart(today: string): string {
  return `${today.slice(0, 7)}-01`
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A day from the address, or the fallback when it is missing or not yyyy-mm-dd. */
export function dayOr(value: string | null, fallback: string): string {
  return value && DAY.test(value) ? value : fallback
}

/** What customers owe, or is owed to suppliers, and how much of it is past due. */
export function owedTotals(rows: (ReceivableDto | PayableDto)[]): { balance: number; overdue: number; partners: number } {
  return rows.reduce((sum, row) => ({
    balance: sum.balance + row.balance,
    overdue: sum.overdue + row.days1To30 + row.days31To60 + row.days61To90 + row.over90,
    partners: sum.partners + (row.balance > 0 ? 1 : 0),
  }), { balance: 0, overdue: 0, partners: 0 })
}

/** Confirmed orders not shipped in full, and the value of what is left to ship at the order prices. */
export function openOrders(orders: SalesOrderDto[]): { count: number; value: number } {
  const open = orders.filter((one) => one.status === 'confirmed' && one.shipping !== 'full')
  return {
    count: open.length,
    value: open.reduce((sum, one) => sum + one.lines.reduce((lines, line) =>
      lines + Math.max(line.quantity - (line.shippedQuantity ?? 0), 0) * line.unitPrice, 0), 0),
  }
}

export interface OrderMargin {
  salesOrderId: string
  orderNumber: string
  partnerName: string | null
  revenue: number
  /** Quantity times each item's standard unit cost; null when an item has no cost. */
  cost: number | null
  margin: number | null
  rate: number | null
}

/**
 * The margin of each confirmed order at standard cost (docs/architecture/adr/ADR-062-overview.md decision 3): its value less its
 * quantities times the items' unit costs. An order with an item of no cost shows no margin rather than a wrong one.
 */
export function orderMargins(orders: SalesOrderDto[], items: ItemDto[], limit = 10): OrderMargin[] {
  const costOf = new Map(items.map((item) => [item.itemId, item.unitCost && item.unitCost > 0 ? item.unitCost : null]))
  return orders
    .filter((one) => one.status === 'confirmed')
    .sort((a, b) => compareDocumentNumbers(b.orderNumber, a.orderNumber))
    .slice(0, limit)
    .map((one) => {
      const revenue = one.lines.reduce((sum, line) => sum + line.lineValue, 0)
      const known = one.lines.every((line) => costOf.get(line.itemId) != null)
      const cost = known ? one.lines.reduce((sum, line) => sum + line.quantity * (costOf.get(line.itemId) ?? 0), 0) : null
      const margin = cost == null ? null : revenue - cost
      return { salesOrderId: one.salesOrderId, orderNumber: one.orderNumber, partnerName: one.partnerName ?? null, revenue, cost, margin,
        rate: margin == null || revenue === 0 ? null : margin / revenue }
    })
}

/** Deals still open (lead, qualified, proposal) and their expected amounts. */
export function openPipeline(opportunities: OpportunityDto[]): { count: number; amount: number } {
  const open = opportunities.filter((one) => one.stage === 'lead' || one.stage === 'qualified' || one.stage === 'proposal')
  return { count: open.length, amount: open.reduce((sum, one) => sum + (one.expectedAmount ?? 0), 0) }
}

/** Work orders under way and those past their planned end without being completed. */
export function workOrderTotals(orders: WorkOrderDto[], now: Date): { open: number; inProgress: number; late: number } {
  const open = orders.filter((one) => one.workOrderStatus !== 'completed' && one.workOrderStatus !== 'cancelled')
  return {
    open: open.length,
    inProgress: open.filter((one) => one.workOrderStatus === 'in_progress').length,
    late: open.filter((one) => one.plannedEndAt != null && new Date(one.plannedEndAt).getTime() < now.getTime()).length,
  }
}

/**
 * Stock on hand valued at each item's standard unit cost, and how many items are below their safety stock. The value is null when
 * an item in stock has no cost, rather than leaving that stock out.
 */
export function stockTotals(stock: InventoryDto[], items: ItemDto[], reorder: ReorderLineDto[]): { value: number | null; below: number } {
  const costOf = new Map(items.map((item) => [item.itemId, item.unitCost && item.unitCost > 0 ? item.unitCost : null]))
  const held = stock.filter((one) => one.quantity > 0)
  const known = held.every((one) => costOf.get(one.itemId) != null)
  return {
    value: known ? Math.round(held.reduce((sum, one) => sum + one.quantity * (costOf.get(one.itemId) ?? 0), 0)) : null,
    below: reorder.filter((line) => line.shortageQuantity > 0).length,
  }
}
