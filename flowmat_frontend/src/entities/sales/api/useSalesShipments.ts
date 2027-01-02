import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** A shipment of a confirmed sales order (docs/architecture/adr/ADR-054-sales-shipments.md). */
export interface SalesShipmentDto {
  shipmentId: string
  projectId: string
  shipmentNumber: string
  status: 'shipped' | 'cancelled'
  salesOrderId: string
  orderNumber: string | null
  partnerId: string | null
  partnerName: string | null
  customerReference: string | null
  shippedOn: string
  note: string | null
  shipmentValue: number
  lines: {
    lineId: string
    lineNo: number
    orderLineId: string
    itemId: string
    itemCode: string
    itemName: string
    unitCode: string | null
    inventoryId: string
    lotNo: string | null
    location: string | null
    quantity: number
    unitPrice: number
    lineValue: number
    /** What the customer called the item when it was shipped (ADR-119). */
    customerItemCode?: string | null
    customerItemName?: string | null
  }[]
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
  /** 한도를 넘긴 고객에게 보낸 이유(ADR-074); 그 전 서버에는 없다. */
  creditOverrideReason?: string | null
}

export interface ShippingStockDto {
  inventoryId: string
  location: string | null
  lotId: string | null
  lotNo: string | null
  expiryDate: string | null
  /** What this line can take from the record: free stock and what the line holds there. */
  availableQuantity: number
  /** What this line holds on the record (ADR-066); absent from a server before it. */
  heldForLine?: number
}

/** What is left to ship of each order line and the stock it can leave from, earliest expiry first, with suggested picks. */
export interface ShippingOptionsDto {
  salesOrderId: string
  orderNumber: string
  lines: {
    orderLineId: string
    lineNo: number
    itemId: string
    itemCode: string
    itemName: string
    unitCode: string | null
    orderedQuantity: number
    shippedQuantity: number
    remainingQuantity: number
    stock: ShippingStockDto[]
    suggested: { inventoryId: string; quantity: number }[]
  }[]
}

export interface ShipmentInput {
  salesOrderId: string
  shippedOn: string
  note: string | null
  /** The same id for a repeat of this request, so a lost answer does not ship twice. */
  requestId: string
  lines: { orderLineId: string; inventoryId: string; quantity: number }[]
  /** 여신 한도를 넘긴 고객에게 보낼 때만, 이유와 함께(ADR-074). */
  overCreditLimit?: boolean
  creditReason?: string
}

const optionsKey = (salesOrderId: string) => ['shipping-options', salesOrderId]
const listKey = (projectId: string, salesOrderId: string) => ['sales-shipments', projectId, salesOrderId]

export function useShippingOptionsQuery(salesOrderId: string | null) {
  return useQuery<ShippingOptionsDto>({
    queryKey: optionsKey(salesOrderId ?? ''),
    enabled: Boolean(salesOrderId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ShippingOptionsDto>>(
      `/sales-orders/${encodeURIComponent(salesOrderId ?? '')}/shipping-options`)),
  })
}

export function useOrderShipmentsQuery(projectId: string, salesOrderId: string | null) {
  return useQuery<SalesShipmentDto[]>({
    queryKey: listKey(projectId, salesOrderId ?? ''),
    enabled: Boolean(projectId && salesOrderId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesShipmentDto[]>>(
      `/sales-shipments?projectId=${encodeURIComponent(projectId)}&salesOrderId=${encodeURIComponent(salesOrderId ?? '')}`)),
  })
}

export function useShipmentQuery(shipmentId: string) {
  return useQuery<SalesShipmentDto>({
    queryKey: ['sales-shipment', shipmentId],
    enabled: Boolean(shipmentId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesShipmentDto>>(
      `/sales-shipments/${encodeURIComponent(shipmentId)}`)),
  })
}

/**
 * Shipping and cancelling refresh the order's shipments, what is left to ship and to hold, and the order list (its shipping
 * state).
 */
export function useShipmentMutations(projectId: string, salesOrderId: string | null) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: listKey(projectId, salesOrderId ?? '') }),
    client.invalidateQueries({ queryKey: optionsKey(salesOrderId ?? '') }),
    client.invalidateQueries({ queryKey: ['reservation-options', salesOrderId ?? ''] }),
    client.invalidateQueries({ queryKey: ['sales-orders', projectId] }),
  ])
  return {
    ship: useMutation({
      mutationFn: async (input: ShipmentInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesShipmentDto>>('/sales-shipments', input)),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ shipmentId, reason }: { shipmentId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesShipmentDto>>(
          `/sales-shipments/${encodeURIComponent(shipmentId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}
