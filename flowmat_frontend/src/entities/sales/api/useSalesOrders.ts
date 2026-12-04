import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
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

export interface SalesOrderLineInput {
  itemId: string
  quantity: number
  unitPrice: number
  note: string | null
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

export function useSalesOrdersQuery(projectId: string) {
  return useQuery<SalesOrderDto[]>({
    queryKey: key(projectId),
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesOrderDto[]>>(
      `/sales-orders?projectId=${encodeURIComponent(projectId)}`)),
  })
}

export function useSalesOrderMutations(projectId: string) {
  const client = useQueryClient()
  // The list, and the one order a print holds (useSalesOrderQuery), so a print after a save shows the saved quote.
  const refresh = (order?: SalesOrderDto) => Promise.all([
    client.invalidateQueries({ queryKey: key(projectId) }),
    order ? client.invalidateQueries({ queryKey: ['sales-order', order.salesOrderId] }) : Promise.resolve(),
  ])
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
      mutationFn: async ({ salesOrderId, expectedVersion, reason }: { salesOrderId: string; expectedVersion: number; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>(`${path(salesOrderId)}/cancel`, { expectedVersion, reason })),
      onSuccess: (order: SalesOrderDto) => refresh(order),
    }),
    /** Gives up the rest of a confirmed order, saying why (ADR-067); what it holds is released. */
    close: useMutation({
      mutationFn: async ({ salesOrderId, expectedVersion, reason }: { salesOrderId: string; expectedVersion: number; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>(`${path(salesOrderId)}/close`, { expectedVersion, reason })),
      onSuccess: refresh,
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
