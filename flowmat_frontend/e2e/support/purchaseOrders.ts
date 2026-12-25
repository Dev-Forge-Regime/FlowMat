import type { Request } from '@playwright/test'

/** The parts of a mocked order that the reads look at. */
type Order = Record<string, unknown>
type Line = { lineId: string; itemId: string; itemCode?: string; itemName?: string }

export const EMPTY_SUMMARY = { anyDelivery: false, anySpend: false, delivery: [], spend: [], credits: [], pricedItems: [] }

interface Extra {
  /** What the server would add up by supplier, for the periods asked for (0: all time). */
  summary?: (deliveryDays: number, spendDays: number) => object
  prices?: object
}

const READS = /^\/api\/purchase-orders(?:\/([^/]+))?$/

/** Whether it reads purchase orders in any way: all, a page, one, or what is worked out from them. */
export function readsPurchaseOrders(request: Request): boolean {
  return request.method() === 'GET' && READS.test(new URL(request.url()).pathname)
}

/**
 * What the server answers such a read when the project has these orders, newest first (docs/domain/purchasing.md PO53-PO54).
 * They can be any objects: a spec types its orders as it likes, or not at all.
 */
export function purchaseOrderAnswer(url: string, given: readonly unknown[], extra: Extra = {}): unknown {
  const orders = given as Order[]
  const { pathname, searchParams } = new URL(url)
  const what = READS.exec(pathname)?.[1]
  const asked = (name: string) => searchParams.get(name)?.trim().toLowerCase() || null
  const status = asked('status')
  const found = orders.filter((order) => !status || order.status === status)
  if (!what) return found
  if (what === 'supplier-summary') return extra.summary?.(Number(asked('deliveryDays')), Number(asked('spendDays'))) ?? EMPTY_SUMMARY
  if (what === 'item-prices') return extra.prices ?? { suppliers: [], history: [] }
  if (what === 'supplier-names') return [...new Set(orders.map((order) => order.supplierName))].sort()
  if (what !== 'search') return orders.find((order) => order.purchaseOrderId === decodeURIComponent(what)) ?? null

  const lines = (order: Order) => (order.lines ?? []) as Line[]
  const q = asked('q')
  const lotNo = asked('lotNo')
  const itemId = searchParams.get('itemId')
  const ncr = searchParams.get('nonconformityId')
  const matching = found.filter((order) =>
    (!q || [order.orderNumber, order.supplierName, ...lines(order).flatMap((line) => [line.itemCode, line.itemName])]
      .some((text) => String(text ?? '').toLowerCase().includes(q)))
    && (!lotNo || ((order.receipts ?? []) as { lineId: string; lotNo: string | null }[]).some((receipt) =>
      receipt.lotNo?.toLowerCase() === lotNo && (!itemId || lines(order).some((line) => line.lineId === receipt.lineId && line.itemId === itemId))))
    && (lotNo || !itemId || lines(order).some((line) => line.itemId === itemId))
    && (!ncr || ((order.returns ?? []) as { nonconformityId?: string | null }[]).some((back) => back.nonconformityId === ncr)))
  const from = Number(searchParams.get('cursor') ?? 0)
  const to = from + Number(searchParams.get('limit') ?? 100)
  return { items: matching.slice(from, to), nextCursor: to < matching.length ? String(to) : null }
}
