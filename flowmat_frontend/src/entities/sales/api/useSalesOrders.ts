import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** `closed`: confirmed, then closed with the rest given up (ADR-067); it can be reopened. */
export type SalesOrderStatus = 'quote' | 'confirmed' | 'closed' | 'cancelled'

export interface SalesOrderLineDto {
  lineId: string
  lineNo: number
  itemId: string
  itemCode: string
  itemName: string
  unitCode: string | null
  quantity: number
  unitPrice: number
  /** Quantity times unit price. */
  lineValue: number
  note: string | null
  /** What has left on shipments that are not cancelled (ADR-054). */
  shippedQuantity: number
  /** The work orders made for this line (ADR-055); absent from a server before it. */
  workOrders?: { workOrderId: string; workOrderNumber: string | null; status: string; targetQuantity: number | null }[]
  /** What the line still holds (ADR-066); absent from a server before it. */
  reservedQuantity?: number
  reservations?: SalesOrderReservationDto[]
  /** What the customer called the item when the quote was last saved (ADR-119). */
  customerItemCode?: string | null
  customerItemName?: string | null
  /** The line's own day; empty when it follows the order's (ADR-120). */
  dueDate?: string | null
}

/** Stock a line still holds on one record (docs/architecture/adr/ADR-066-sales-order-reservations.md). */
export interface SalesOrderReservationDto {
  reservationId: string
  inventoryId: string
  lotId: string | null
  lotNo: string | null
  location: string | null
  heldQuantity: number
}

/** A due date moved on a confirmed order, and why; no line for the order's own date. */
export interface SalesOrderDateChangeDto {
  changeId: string
  lineId: string | null
  lineNo: number | null
  previousDate: string | null
  dueDate: string | null
  reason: string
  changedBy: string
  changedAt: string
}

/** A quote that becomes a sales order under the same number (docs/architecture/adr/ADR-053-sales-orders.md). */
export interface SalesOrderDto {
  salesOrderId: string
  projectId: string
  orderNumber: string
  status: SalesOrderStatus
  partnerId: string
  /** The customer's name when the order was written. */
  partnerName: string
  customerReference: string | null
  orderDate: string
  dueDate: string | null
  note: string | null
  orderValue: number
  lines: SalesOrderLineDto[]
  version: number
  createdBy: string
  createdAt: string
  updatedBy: string | null
  updatedAt: string | null
  confirmedBy: string | null
  confirmedAt: string | null
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
  /** Worked out from the shipments that are not cancelled. */
  shipping: 'none' | 'partial' | 'full'
  /** Who closed it, when and why (ADR-067); absent from a server before it. */
  closedBy?: string | null
  closedAt?: string | null
  closeReason?: string | null
  /** Who confirmed it over the customer's credit limit, when and why (ADR-071); absent from a server before it. */
  creditOverrideBy?: string | null
  creditOverrideAt?: string | null
  creditOverrideReason?: string | null
  /** Due dates moved after it was confirmed, newest first (ADR-120); absent from a server before it. */
  dateChanges?: SalesOrderDateChangeDto[]
}

/**
 * Where a quote would take its customer against the credit limit (docs/architecture/adr/ADR-071-credit-limit.md), in whole won
 * with tax: owed and shipped-not-invoiced, still to ship on other confirmed orders, and this order. No limit is null, never over.
 */
export interface CreditCheckDto {
  salesOrderId: string
  partnerId: string
  creditLimit: number | null
  owed: number
  openOrders: number
  thisOrder: number
  total: number
  over: boolean
}

/** The credit check of one quote, asked for when its confirm is refused (ADR-071 decision 3). */
export async function fetchCreditCheck(salesOrderId: string): Promise<CreditCheckDto> {
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<CreditCheckDto>>(
    `/sales-orders/${encodeURIComponent(salesOrderId)}/credit`))
}

/**
 * An open work order made for an order's line (docs/architecture/adr/ADR-055-order-to-plan.md decision 7). `blockedBy` says why
 * it cannot be cancelled with the order: it has `started`, or only the project owner may (`owner_only`); null when it can.
 */
export interface OpenWorkOrderDto {
  lineNo: number
  workOrderId: string
  workOrderNumber: string | null
  status: string
  itemCode: string
  itemName: string
  unitCode: string | null
  targetQuantity: number | null
  producedQuantity: number
  blockedBy: 'started' | 'owner_only' | null
}

/** Kept under the orders' key, so whatever reloads the orders reloads these too. */
export function useOpenWorkOrdersQuery(projectId: string, salesOrderId: string, enabled: boolean) {
  return useQuery<OpenWorkOrderDto[]>({
    queryKey: ['sales-orders', projectId, 'open-work-orders', salesOrderId],
    enabled: Boolean(projectId && salesOrderId) && enabled,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<OpenWorkOrderDto[]>>(
      `/sales-orders/${encodeURIComponent(salesOrderId)}/open-work-orders`)),
  })
}

export interface SalesOrderLineInput {
  itemId: string
  quantity: number
  unitPrice: number
  note: string | null
  /** Sent only when the line has a day of its own. */
  dueDate?: string
}

export interface SalesOrderInput {
  partnerId: string
  customerReference: string | null
  orderDate: string
  dueDate: string | null
  note: string | null
  lines: SalesOrderLineInput[]
}

const key = (projectId: string) => ['sales-orders', projectId]

/** The quotes and orders that match, a page at a time. */
export function useSalesOrderPagesQuery(projectId: string, filter: { status?: string; q?: string }, pageSize = 100) {
  return usePagedList<SalesOrderDto>(key(projectId), '/sales-orders', projectId, filter, pageSize)
}

export async function fetchSalesOrder(salesOrderId: string): Promise<SalesOrderDto> {
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesOrderDto>>(`/sales-orders/${encodeURIComponent(salesOrderId)}`))
}

/** One of the orders listed, whichever page it is on, kept under the list's key so that what reloads the list reloads it too. */
export function useListedSalesOrderQuery(projectId: string, salesOrderId: string | null, row?: SalesOrderDto) {
  return useQuery<SalesOrderDto>({
    queryKey: [...key(projectId), 'one', salesOrderId],
    enabled: Boolean(projectId) && salesOrderId !== null,
    placeholderData: row,
    queryFn: () => fetchSalesOrder(salesOrderId ?? ''),
  })
}

/** Confirmed orders not shipped in full and what is left of them at the order prices, counted on the server over every order. */
export function useOrdersToShipQuery(projectId: string) {
  return useQuery<{ count: number; value: number }>({
    queryKey: [...key(projectId), 'to-ship'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<{ count: number; value: number }>>(
      `/sales-orders/to-ship?projectId=${encodeURIComponent(projectId)}`)),
  })
}

export function useSalesOrderMutations(projectId: string) {
  const client = useQueryClient()
  // The list, and the one order a print holds (useSalesOrderQuery), so a print after a save shows the saved quote.
  const refresh = (order?: SalesOrderDto) => Promise.all([
    client.invalidateQueries({ queryKey: key(projectId) }),
    order ? client.invalidateQueries({ queryKey: ['sales-order', order.salesOrderId] }) : Promise.resolve(),
    // A deal shows its quote's status (ADR-060 decision 5).
    client.invalidateQueries({ queryKey: ['opportunities', projectId] }),
  ])
  // Ending an order may cancel its work orders too (ADR-055 decision 7): only then does the request name them.
  type End = { salesOrderId: string; expectedVersion: number; reason: string; cancelWorkOrderIds?: string[] }
  const endBody = ({ expectedVersion, reason, cancelWorkOrderIds }: End) =>
    cancelWorkOrderIds?.length ? { expectedVersion, reason, cancelWorkOrderIds } : { expectedVersion, reason }
  const ended = (order: SalesOrderDto, sent: End) => Promise.all([refresh(order),
    sent.cancelWorkOrderIds?.length ? client.invalidateQueries({ queryKey: ['work-orders', projectId] }) : Promise.resolve()])
  // A refusal may be a work order that has moved on: the list is read again.
  const refused = (_: unknown, sent: End) => sent.cancelWorkOrderIds?.length ? refresh() : undefined
  const path = (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}`
  return {
    create: useMutation({
      mutationFn: async (input: SalesOrderInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>('/sales-orders', { projectId, ...input })),
      onSuccess: (order: SalesOrderDto) => refresh(order),
    }),
    /** A quote sent whole, from the version it was opened at. */
    update: useMutation({
      mutationFn: async ({ salesOrderId, input, expectedVersion }: { salesOrderId: string; input: SalesOrderInput; expectedVersion: number }) =>
        unwrapApiResponse(await httpClient.put<ApiEnvelope<SalesOrderDto>>(path(salesOrderId), { ...input, expectedVersion })),
      onSuccess: (order: SalesOrderDto) => refresh(order),
    }),
    /** Over the customer's credit limit it goes through only with overCreditLimit and a reason (ADR-071 decision 3). */
    confirm: useMutation({
      mutationFn: async ({ salesOrderId, expectedVersion, overCreditLimit, reason }:
        { salesOrderId: string; expectedVersion: number; overCreditLimit?: boolean; reason?: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>(`${path(salesOrderId)}/confirm`,
          overCreditLimit ? { expectedVersion, overCreditLimit, reason } : { expectedVersion })),
      onSuccess: (order: SalesOrderDto) => refresh(order),
    }),
    cancel: useMutation({
      mutationFn: async (input: End) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>(`${path(input.salesOrderId)}/cancel`, endBody(input))),
      onSuccess: ended,
      onError: refused,
    }),
    /** Gives up the rest of a confirmed order, saying why (ADR-067); what it holds is released. */
    close: useMutation({
      mutationFn: async (input: End) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>(`${path(input.salesOrderId)}/close`, endBody(input))),
      onSuccess: ended,
      onError: refused,
    }),
    /** Moves due dates of a confirmed order, saying why (ADR-120); the order's own date whole, and only the lines that move. */
    changeDueDates: useMutation({
      mutationFn: async ({ salesOrderId, ...input }: { salesOrderId: string; expectedVersion: number; dueDate: string | null;
        lines: { lineId: string; dueDate: string | null }[]; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>(`${path(salesOrderId)}/due-dates`, input)),
      onSuccess: (order: SalesOrderDto) => refresh(order),
    }),
    reopen: useMutation({
      mutationFn: async ({ salesOrderId, expectedVersion }: { salesOrderId: string; expectedVersion: number }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>(`${path(salesOrderId)}/reopen`, { expectedVersion })),
      onSuccess: refresh,
    }),
  }
}

/** One quote or order, for a document that prints it (docs/architecture/adr/ADR-064-quote-print.md). */
export function useSalesOrderQuery(salesOrderId: string) {
  return useQuery<SalesOrderDto>({
    queryKey: ['sales-order', salesOrderId],
    enabled: Boolean(salesOrderId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesOrderDto>>(
      `/sales-orders/${encodeURIComponent(salesOrderId)}`)),
  })
}
