import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import type { SalesOrderDto } from './useSalesOrders'

/** A record a line can hold; `madeForLine`: its LOT came out of a work order made for the line (ADR-055). */
export interface ReservationStockDto {
  inventoryId: string
  location: string | null
  lotId: string | null
  lotNo: string | null
  expiryDate: string | null
  availableQuantity: number
  madeForLine: boolean
}

/**
 * What each line of a confirmed order can still hold and the stock it can hold, the LOTs its own work orders made first
 * (docs/architecture/adr/ADR-066-sales-order-reservations.md decision 2), with suggested picks.
 */
export interface ReservationOptionsDto {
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
    heldQuantity: number
    leftToReserve: number
    stock: ReservationStockDto[]
    suggested: { inventoryId: string; quantity: number }[]
  }[]
}

export interface ReservationInput {
  salesOrderId: string
  /** The same id for a repeat of this request, so a lost answer does not hold twice. */
  requestId: string
  lines: { orderLineId: string; inventoryId: string; quantity: number }[]
}

const optionsKey = (salesOrderId: string) => ['reservation-options', salesOrderId]

export function useReservationOptionsQuery(salesOrderId: string | null) {
  return useQuery<ReservationOptionsDto>({
    queryKey: optionsKey(salesOrderId ?? ''),
    enabled: Boolean(salesOrderId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ReservationOptionsDto>>(
      `/sales-orders/${encodeURIComponent(salesOrderId ?? '')}/reservation-options`)),
  })
}

/**
 * Holding and releasing answer the order; they reload the orders (and so the plan suggestions), what can still be held, and what
 * can be shipped, since held stock is shipped first and others cannot take it.
 */
export function useReservationMutations(projectId: string, salesOrderId: string | null) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: optionsKey(salesOrderId ?? '') }),
    client.invalidateQueries({ queryKey: ['shipping-options', salesOrderId ?? ''] }),
    client.invalidateQueries({ queryKey: ['sales-orders', projectId] }),
  ])
  return {
    reserve: useMutation({
      mutationFn: async (input: ReservationInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>('/sales-order-reservations', input)),
      onSuccess: refresh,
    }),
    release: useMutation({
      mutationFn: async ({ reservationId, reason }: { reservationId: string; reason: string | null }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesOrderDto>>(
          `/sales-order-reservations/${encodeURIComponent(reservationId)}/release`, { reason })),
      onSuccess: refresh,
    }),
  }
}
