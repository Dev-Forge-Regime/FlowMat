import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

export type PurchaseCostKind = 'freight' | 'duty' | 'customs' | 'insurance' | 'other'

/** Freight, duty or the like, in whole won before tax, split over receipts (docs/architecture/adr/ADR-117-purchase-extra-costs.md). */
export interface PurchaseCostDto {
  costId: string
  costNumber: string
  kind: PurchaseCostKind
  vendorName: string
  incurredOn: string
  amount: number
  basis: 'value' | 'quantity'
  note: string | null
  status: 'recorded' | 'cancelled'
  cancelReason: string | null
  shares: { receiptId: string; orderNumber: string; itemId: string; itemCode: string | null; lotNo: string | null; quantity: number; amount: number }[]
}

export interface PurchaseCostInput {
  projectId: string
  /** The same id for a repeat of this request, so a lost answer does not record it twice. */
  requestId: string
  kind: PurchaseCostKind
  vendorName: string
  incurredOn: string
  amount: number
  basis: 'value' | 'quantity'
  note: string | null
  receiptIds: string[]
}

export function usePurchaseCostsQuery(projectId: string, purchaseOrderId: string) {
  return useQuery<PurchaseCostDto[]>({
    queryKey: ['purchase-costs', projectId, purchaseOrderId],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseCostDto[]>>(
      `/purchase-costs?purchaseOrderId=${encodeURIComponent(purchaseOrderId)}`)),
  })
}

export function usePurchaseCostMutations(projectId: string) {
  const client = useQueryClient()
  // A cost changes the profit of the orders that shipped the LOTs, and nothing else.
  const onSuccess = () => Promise.all([client.invalidateQueries({ queryKey: ['purchase-costs', projectId] }),
    client.invalidateQueries({ queryKey: ['sales-margins', projectId] })])
  return {
    record: useMutation({
      mutationFn: async (input: PurchaseCostInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<PurchaseCostDto>>('/purchase-costs', input)),
      onSuccess,
    }),
    cancel: useMutation({
      mutationFn: async ({ costId, reason }: { costId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<PurchaseCostDto>>(`/purchase-costs/${encodeURIComponent(costId)}/cancel`, { reason })),
      onSuccess,
    }),
  }
}
