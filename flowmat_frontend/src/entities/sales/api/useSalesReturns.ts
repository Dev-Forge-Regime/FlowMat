import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** Part of a shipment line the customer sent back (docs/architecture/adr/ADR-069-sales-returns.md). */
export interface SalesReturnDto {
  returnId: string
  projectId: string
  returnNumber: string
  status: 'returned' | 'cancelled'
  salesOrderId: string
  orderNumber: string | null
  shipmentId: string
  shipmentNumber: string | null
  shipmentLineId: string
  orderLineId: string
  itemId: string
  itemCode: string | null
  itemName: string | null
  unitCode: string | null
  inventoryId: string
  lotNo: string | null
  location: string | null
  quantity: number
  /** The customer wants it again, so it is left to ship once more. */
  replace: boolean
  returnedOn: string
  reason: string
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
}

export interface SalesReturnInput {
  shipmentLineId: string
  quantity: number
  /** Empty for the place it left from. */
  location: string | null
  replace: boolean
  returnedOn: string
  reason: string
  /** The same id for a repeat of this request, so a lost answer does not take stock back twice. */
  requestId: string
}

const key = (projectId: string, salesOrderId: string) => ['sales-returns', projectId, salesOrderId]

export function useOrderReturnsQuery(projectId: string, salesOrderId: string | null) {
  return useQuery<SalesReturnDto[]>({
    queryKey: key(projectId, salesOrderId ?? ''),
    enabled: Boolean(projectId && salesOrderId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesReturnDto[]>>(
      `/sales-returns?projectId=${encodeURIComponent(projectId)}&salesOrderId=${encodeURIComponent(salesOrderId ?? '')}`)),
  })
}

/**
 * Returning and cancelling a return move stock and what is left to ship; they reload the returns, the orders (and so the plan
 * suggestions), and what can be shipped or held.
 */
export function useReturnMutations(projectId: string, salesOrderId: string | null) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: key(projectId, salesOrderId ?? '') }),
    client.invalidateQueries({ queryKey: ['sales-orders', projectId] }),
    client.invalidateQueries({ queryKey: ['shipping-options', salesOrderId ?? ''] }),
    client.invalidateQueries({ queryKey: ['reservation-options', salesOrderId ?? ''] }),
  ])
  return {
    create: useMutation({
      mutationFn: async (input: SalesReturnInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesReturnDto>>('/sales-returns', input)),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ returnId, reason }: { returnId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesReturnDto>>(
          `/sales-returns/${encodeURIComponent(returnId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}
