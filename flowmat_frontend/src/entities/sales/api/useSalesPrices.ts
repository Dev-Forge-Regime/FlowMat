import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse, unwrapApiVoidResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** A customer's own unit price for an item (docs/architecture/adr/ADR-072-customer-prices.md), with the item as it is now. */
export interface SalesPriceDto {
  priceId: string
  projectId: string
  partnerId: string
  itemId: string
  itemCode: string | null
  itemName: string | null
  unitCode: string | null
  unitPrice: number
  note: string | null
  version: number
}

const key = (projectId: string, partnerId: string) => ['sales-prices', projectId, partnerId]

/** One customer's prices; asks nothing until a customer is chosen. */
export function useSalesPricesQuery(projectId: string, partnerId: string) {
  return useQuery<SalesPriceDto[]>({
    queryKey: key(projectId, partnerId),
    enabled: Boolean(projectId && partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesPriceDto[]>>(
      `/sales-prices?projectId=${encodeURIComponent(projectId)}&partnerId=${encodeURIComponent(partnerId)}`)),
  })
}

export function useSalesPriceMutations(projectId: string, partnerId: string) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: key(projectId, partnerId) })
  const path = (priceId: string) => `/sales-prices/${encodeURIComponent(priceId)}`
  return {
    create: useMutation({
      mutationFn: async ({ itemId, unitPrice, note }: { itemId: string; unitPrice: number; note: string | null }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesPriceDto>>('/sales-prices',
          { projectId, partnerId, itemId, unitPrice, note })),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: async ({ priceId, unitPrice, note, expectedVersion }:
        { priceId: string; unitPrice: number; note: string | null; expectedVersion: number }) =>
        unwrapApiResponse(await httpClient.put<ApiEnvelope<SalesPriceDto>>(path(priceId), { unitPrice, note, expectedVersion })),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: async (priceId: string) => unwrapApiVoidResponse(await httpClient.delete<ApiEnvelope<null>>(path(priceId))),
      onSuccess: refresh,
    }),
  }
}
