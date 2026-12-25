import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** docs/domain/purchasing.md PO3-PO4. */
export type PurchaseOrderStatus = 'draft' | 'ordered' | 'received' | 'closed' | 'cancelled'

export interface PurchaseOrderLineDto {
  lineId: string
  lineNo: number
  itemId: string
  itemCode: string
  itemName: string | null
  /** The item's stock unit, which the quantities are in. */
  unitCode: string | null
  lotTracked: boolean
  quantity: number
  receivedQuantity: number
  remainingQuantity: number
  expectedDate: string | null
  note: string | null
  /** Per stock unit; null while not agreed (docs/domain/purchasing.md PO14). */
  unitPrice?: number | null
  /** Quantity × unit price; null without a price. */
  lineValue?: number | null
  /** Sent back to the supplier; what was received stays (PO27). */
  returnedQuantity?: number
  /** The supplier's own code for the item, kept as the order was placed (PO45); null on a draft or without one. */
  supplierItemCode?: string | null
  /** Sent back to be replaced on this line (PO46); receivedQuantity counts the replacements too. */
  replacementQuantity?: number
}

export interface PurchaseReceiptDto {
  receiptId: string
  lineId: string
  itemCode: string
  quantity: number
  inventoryId: string
  location: string | null
  lotNo: string | null
  receivedBy: string
  receivedAt: string
}

/** A change to a supplier credit kept for a return, and why (docs/domain/purchasing.md PO52); no amount withdrew it. */
export interface PurchaseCreditChangeDto {
  amount: number | null
  amountText?: string | null
  creditNote: string | null
  reason: string
  changedBy: string
  changedAt: string
}

/** Stock received on a line and sent back to the supplier (docs/domain/purchasing.md PO26-PO28). */
export interface PurchaseReturnDto {
  returnId: string
  lineId: string
  itemCode: string
  quantity: number
  inventoryId: string
  location: string | null
  lotNo: string | null
  reason: string
  returnedBy: string
  returnedAt: string
  /** The NCR it went back for and its number (PO42); null when none. */
  nonconformityId?: string | null
  ncrNo?: string | null
  /** The supplier replaces it on the same line (PO46). */
  replacement?: boolean
  /** What the supplier credited for it, with their credit note, who kept it and when (PO47); null until then. */
  creditAmount?: number | null
  creditAmountText?: string | null
  creditNote?: string | null
  creditedBy?: string | null
  creditedAt?: string | null
  /** Every change to the credit, oldest first; the latest stands (PO52). */
  creditChanges?: PurchaseCreditChangeDto[]
}

/** An expected date moved on an order being received (docs/domain/purchasing.md PO23); no line is the order's own. */
export interface PurchaseOrderDateChangeDto {
  changeId: string
  lineId: string | null
  itemCode: string | null
  previousDate: string | null
  expectedDate: string | null
  reason: string
  changedBy: string
  changedAt: string
}

/** One approval a draft needs or got (docs/domain/purchasing.md PO50). */
export interface PurchaseApprovalDto {
  approverId: string
  /** The order value it is needed from; null on an order that is no longer a draft. */
  fromValue: number | null
  /** The owner's, from the approval limit. */
  projectOwner: boolean
  /** Null while it waits. */
  approvedAt: string | null
}

export interface PurchaseOrderDto {
  purchaseOrderId: string
  projectId: string
  orderNumber: string
  /** As the order was placed; a later rename of the supplier does not change it. */
  supplierName: string
  /** The supplier's partner id; null on an older order kept by its name only (PO20a). */
  supplierId?: string | null
  status: PurchaseOrderStatus
  expectedDate: string | null
  note: string | null
  createdBy: string
  createdAt: string
  orderedBy: string | null
  orderedAt: string | null
  /** Who received the last of it, closed it or cancelled it. */
  endedBy: string | null
  endedAt: string | null
  endReason: string | null
  lines: PurchaseOrderLineDto[]
  receipts: PurchaseReceiptDto[]
  /** The known line values added up; valueComplete when every line has a price (PO14). */
  orderValue?: number
  valueComplete?: boolean
  dateChanges?: PurchaseOrderDateChangeDto[]
  returns?: PurchaseReturnDto[]
  /** The project owner who approved the draft as it is (PO34). */
  approvedBy?: string | null
  approvedAt?: string | null
  /** A draft ordered only once approved, under the project's approval limit (PO34). */
  needsApproval?: boolean
  /** Where it is to arrive (PO39). */
  deliverTo?: string | null
  /** A draft's approvals in turn; another order's as they were given (PO50). */
  approvals?: PurchaseApprovalDto[]
}

/** A draft, sent whole. */
export interface PurchaseOrderInput {
  projectId: string
  supplierName: string
  /** The listed supplier's id, when the name is one from the supplier list (PO20a); the server then goes by the id. */
  supplierId?: string
  expectedDate: string | null
  note: string | null
  lines: { itemId: string; quantity: number; expectedDate: string | null; note: string | null; unitPrice?: number | null }[]
  /** Where it is to arrive (PO39); left out for none. */
  deliverTo?: string | null
}

/** What arrived, all lines or none; the same requestId again answers as the order is now. */
export interface PurchaseReceiptInput {
  requestId: string
  lines: { lineId: string; quantity: number; location: string | null; lotNo: string | null; expiryDate: string | null }[]
}

/** One line's stock going back from one stock record (PO26). */
export interface PurchaseReturnInput {
  requestId: string
  lineId: string
  inventoryId: string
  quantity: number
  reason: string
  /** The open NCR, set to return to supplier, that decided it (PO42); left out when none. */
  nonconformityId?: string
  /** The supplier replaces it on the same line, which is then to receive it again (PO46). */
  replacement?: boolean
}

/** What the supplier credited for a return, kept once (PO47). */
export interface PurchaseCreditInput {
  amount: string
  /** The supplier's credit note number; left out when none. */
  creditNote?: string
}

/** A change to a kept credit, with a reason; no amount withdraws it (PO52). */
export interface PurchaseCreditChangeInput {
  amount: string | null
  creditNote?: string
  reason: string
}

/** The order's own expected date, sent whole, and the lines that move (PO22). */
export interface PurchaseOrderDatesInput {
  expectedDate: string | null
  lines: { lineId: string; expectedDate: string | null }[]
  reason: string
}

const key = (projectId: string) => ['purchase-orders', projectId]
const path = (purchaseOrderId: string) => `/purchase-orders/${encodeURIComponent(purchaseOrderId)}`

/** One page of orders, newest first; nextCursor is null at the end (docs/architecture/adr/ADR-103-list-paging.md). */
export interface PurchaseOrderPageDto {
  items: PurchaseOrderDto[]
  nextCursor: string | null
}

/** What the server looks for: text in the number, the supplier or an item, a received LOT of an item, or an NCR a return names. */
export interface PurchaseOrderFilter {
  status?: PurchaseOrderStatus
  q?: string
  lotNo?: string
  itemId?: string
  nonconformityId?: string
}

const WHOLE_PAGE = 500

async function fetchPage(projectId: string, filter: PurchaseOrderFilter, cursor: string | null, limit: number): Promise<PurchaseOrderPageDto> {
  const params = new URLSearchParams({ projectId, ...filter, limit: String(limit) })
  if (cursor) params.set('cursor', cursor)
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseOrderPageDto>>(`/purchase-orders/search?${params.toString()}`))
}

/** The orders that match, a page at a time: what is loaded is not all there is while there is a next page. */
export function usePurchaseOrderPagesQuery(projectId: string, filter: PurchaseOrderFilter, pageSize = 100) {
  return useInfiniteQuery({
    queryKey: [...key(projectId), 'pages', filter, pageSize],
    queryFn: ({ pageParam }) => fetchPage(projectId, filter, pageParam, pageSize),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: Boolean(projectId),
  })
}

/** Every order that matches a narrow filter, such as those that brought a LOT, read to the last page; not asked without one. */
export function useMatchingPurchaseOrdersQuery(projectId: string, filter: PurchaseOrderFilter | null) {
  return useQuery<PurchaseOrderDto[]>({
    queryKey: [...key(projectId), 'matching', filter],
    enabled: Boolean(projectId) && filter !== null,
    queryFn: async () => {
      const all: PurchaseOrderDto[] = []
      let cursor: string | null = null
      do {
        const page = await fetchPage(projectId, filter ?? {}, cursor, WHOLE_PAGE)
        all.push(...page.items)
        cursor = page.nextCursor
      } while (cursor)
      return all
    },
  })
}

/** Every order being received (ordered, not all in yet), for what is on order; finished ones are not sent. */
export function useOpenPurchaseOrdersQuery(projectId: string) {
  return useQuery<PurchaseOrderDto[]>({
    queryKey: [...key(projectId), 'open'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseOrderDto[]>>(
      `/purchase-orders?projectId=${encodeURIComponent(projectId)}&status=ordered`)),
  })
}

/** One order, whichever page it is on; the row already loaded shows until it is in. */
export function usePurchaseOrderQuery(projectId: string, purchaseOrderId: string | null, row?: PurchaseOrderDto) {
  return useQuery<PurchaseOrderDto>({
    queryKey: [...key(projectId), 'one', purchaseOrderId],
    enabled: Boolean(projectId) && purchaseOrderId !== null,
    placeholderData: row,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseOrderDto>>(path(purchaseOrderId ?? ''))),
  })
}

/** How a supplier's purchase orders arrived against their dates (PO24, PO44). */
export interface SupplierDelivery {
  supplierName: string
  /** Fully received orders that had an expected date. */
  received: number
  /** Of those, all in by the first date the order was given. */
  onTimeFirst: number
  /** Of those, all in by the date last agreed. */
  onTimeLast: number
  /** Ordered, past the expected date and not all in yet. */
  lateNow: number
  /** Lines of those orders with a date (their own, or the order's), and of them all in by it. */
  linesReceived: number
  linesOnTime: number
  /** Orders in after the last date, and their days late added up. */
  lateArrivals: number
  daysLate: number
}

/** What was bought from a supplier in a period, at agreed prices (PO41); lines without a price are only counted. */
export interface SupplierSpend {
  supplierName: string
  orders: number
  ordered: number
  received: number
  returned: number
  unpriced: number
}

/** What a supplier still owes back for returns (PO48); returns on lines without a price are left out of due. */
export interface SupplierCredit {
  supplierName: string
  returns: number
  due: number
  unpriced: number
}

export interface SupplierPurchaseSummaryDto {
  /** Whether there is any delivery to tell of, or anything was ordered, over all time. */
  anyDelivery: boolean
  anySpend: boolean
  delivery: SupplierDelivery[]
  spend: SupplierSpend[]
  credits: SupplierCredit[]
  pricedItems: { itemId: string; itemCode: string }[]
}

/** The sums by supplier over every order, added up on the server; the last ones show while a period changes. 0 days: all time. */
export function useSupplierPurchaseSummaryQuery(projectId: string, deliveryDays: number, spendDays: number) {
  return useQuery<SupplierPurchaseSummaryDto>({
    queryKey: [...key(projectId), 'supplier-summary', deliveryDays, spendDays],
    enabled: Boolean(projectId),
    placeholderData: keepPreviousData,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SupplierPurchaseSummaryDto>>(
      `/purchase-orders/supplier-summary?projectId=${encodeURIComponent(projectId)}&deliveryDays=${deliveryDays}&spendDays=${spendDays}`)),
  })
}

/** What each supplier was paid for an item, the cheapest last price first, and the last ten prices, newest first (PO49). */
export interface PurchaseItemPricesDto {
  suppliers: { supplierName: string; lastPrice: number; lastDate: string; lastOrder: string; lowestPrice: number; orders: number }[]
  history: { date: string; supplierName: string; orderNumber: string; unitPrice: number }[]
}

export function usePurchaseItemPricesQuery(projectId: string, itemId: string) {
  return useQuery<PurchaseItemPricesDto>({
    queryKey: [...key(projectId), 'item-prices', itemId],
    enabled: Boolean(projectId) && Boolean(itemId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseItemPricesDto>>(
      `/purchase-orders/item-prices?projectId=${encodeURIComponent(projectId)}&itemId=${encodeURIComponent(itemId)}`)),
  })
}

/** The suppliers the project's orders already name, each once: suggestions while it lists none (PO10). */
export function useOrderSupplierNamesQuery(projectId: string, enabled: boolean) {
  return useQuery<string[]>({
    queryKey: [...key(projectId), 'supplier-names'],
    enabled: Boolean(projectId) && enabled,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<string[]>>(
      `/purchase-orders/supplier-names?projectId=${encodeURIComponent(projectId)}`)),
  })
}

/** Each change reads the orders again; a receipt also changes stock, LOTs and their history. */
export function usePurchaseOrderMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: key(projectId) })
  const post = async (url: string, body?: unknown) =>
    unwrapApiResponse(await httpClient.post<ApiEnvelope<PurchaseOrderDto>>(url, body ?? {}))
  return {
    create: useMutation({
      mutationFn: async (input: PurchaseOrderInput) => post('/purchase-orders', input),
      onSuccess: (saved) => {
        // The new order opens at once, before the lists are read again.
        client.setQueryData([...key(projectId), 'one', saved.purchaseOrderId], saved)
        return refresh()
      },
    }),
    update: useMutation({
      mutationFn: async ({ purchaseOrderId, input }: { purchaseOrderId: string; input: PurchaseOrderInput }) =>
        unwrapApiResponse(await httpClient.put<ApiEnvelope<PurchaseOrderDto>>(path(purchaseOrderId), input)),
      onSuccess: refresh,
    }),
    order: useMutation({
      mutationFn: async (purchaseOrderId: string) => post(`${path(purchaseOrderId)}/order`),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ purchaseOrderId, reason }: { purchaseOrderId: string; reason: string }) =>
        post(`${path(purchaseOrderId)}/cancel`, { reason }),
      onSuccess: refresh,
    }),
    close: useMutation({
      mutationFn: async ({ purchaseOrderId, reason }: { purchaseOrderId: string; reason: string }) =>
        post(`${path(purchaseOrderId)}/close`, { reason }),
      onSuccess: refresh,
    }),
    receive: useMutation({
      mutationFn: async ({ purchaseOrderId, input }: { purchaseOrderId: string; input: PurchaseReceiptInput }) =>
        post(`${path(purchaseOrderId)}/receipts`, input),
      onSuccess: () => {
        void refresh()
        for (const queryKey of [['inventories', projectId], ['lots', projectId], ['inventory-transactions'], ['storage-locations', projectId]]) {
          void client.invalidateQueries({ queryKey })
        }
      },
    }),
    approve: useMutation({
      mutationFn: async (purchaseOrderId: string) => post(`${path(purchaseOrderId)}/approve`),
      onSuccess: refresh,
    }),
    giveBack: useMutation({
      mutationFn: async ({ purchaseOrderId, input }: { purchaseOrderId: string; input: PurchaseReturnInput }) =>
        post(`${path(purchaseOrderId)}/returns`, input),
      onSuccess: () => {
        void refresh()
        for (const queryKey of [['inventories', projectId], ['lots', projectId], ['inventory-transactions']]) {
          void client.invalidateQueries({ queryKey })
        }
      },
    }),
    credit: useMutation({
      mutationFn: async ({ purchaseOrderId, returnId, input }: { purchaseOrderId: string; returnId: string; input: PurchaseCreditInput }) =>
        post(`${path(purchaseOrderId)}/returns/${encodeURIComponent(returnId)}/credit`, input),
      onSuccess: refresh,
    }),
    changeCredit: useMutation({
      mutationFn: async ({ purchaseOrderId, returnId, input }: { purchaseOrderId: string; returnId: string; input: PurchaseCreditChangeInput }) =>
        unwrapApiResponse(await httpClient.put<ApiEnvelope<PurchaseOrderDto>>(
          `${path(purchaseOrderId)}/returns/${encodeURIComponent(returnId)}/credit`, input)),
      onSuccess: refresh,
    }),
    changeDates: useMutation({
      mutationFn: async ({ purchaseOrderId, input }: { purchaseOrderId: string; input: PurchaseOrderDatesInput }) =>
        post(`${path(purchaseOrderId)}/expected-dates`, input),
      onSuccess: refresh,
    }),
  }
}
