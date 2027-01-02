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

/** A customer's price from a quantity on, for a period (docs/architecture/adr/ADR-109-sales-price-tiers.md). */
export interface SalesPriceTierDto {
  tierId: string
  partnerId: string
  itemId: string
  itemCode: string | null
  itemName: string | null
  minQuantity: number
  validFrom: string
  validTo: string | null
  unitPrice: number
  note: string | null
  version: number
}

export interface SalesPriceTierInput {
  minQuantity: number
  validFrom: string
  validTo: string | null
  unitPrice: number
  note: string | null
}

const tierKey = (projectId: string, partnerId: string) => ['sales-price-tiers', projectId, partnerId]

export function useSalesPriceTiersQuery(projectId: string, partnerId: string) {
  return useQuery<SalesPriceTierDto[]>({
    queryKey: tierKey(projectId, partnerId),
    enabled: Boolean(projectId && partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesPriceTierDto[]>>(
      `/sales-prices/tiers?projectId=${encodeURIComponent(projectId)}&partnerId=${encodeURIComponent(partnerId)}`)),
  })
}

export function useSalesPriceTierMutations(projectId: string, partnerId: string) {
  const client = useQueryClient()
  // Refused too: what stood in the way should be shown.
  const refresh = () => client.invalidateQueries({ queryKey: tierKey(projectId, partnerId) })
  const path = (tierId: string) => `/sales-prices/tiers/${encodeURIComponent(tierId)}`
  return {
    create: useMutation({
      mutationFn: async (input: SalesPriceTierInput & { itemId: string }) => unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesPriceTierDto>>(
        '/sales-prices/tiers', { projectId, partnerId, ...input })),
      onSettled: refresh,
    }),
    update: useMutation({
      mutationFn: async ({ tierId, ...input }: SalesPriceTierInput & { tierId: string; expectedVersion: number }) =>
        unwrapApiResponse(await httpClient.put<ApiEnvelope<SalesPriceTierDto>>(path(tierId), input)),
      onSettled: refresh,
    }),
    remove: useMutation({
      mutationFn: async (tierId: string) => unwrapApiVoidResponse(await httpClient.delete<ApiEnvelope<null>>(path(tierId))),
      onSettled: refresh,
    }),
  }
}

/** A price one of the customer's confirmed orders had (docs/architecture/adr/ADR-118-sales-reorder.md). */
export interface PastPriceDto {
  itemId: string
  salesOrderId: string
  orderNumber: string
  orderDate: string
  quantity: number
  unitCode: string | null
  unitPrice: number
}

/** The newest few past prices of each item, newest first; asks nothing until a customer is chosen. */
export function usePastPricesQuery(projectId: string, partnerId: string) {
  return useQuery<PastPriceDto[]>({
    queryKey: ['sales-orders', projectId, 'past-prices', partnerId],
    enabled: Boolean(projectId && partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PastPriceDto[]>>(
      `/sales-orders/past-prices?projectId=${encodeURIComponent(projectId)}&partnerId=${encodeURIComponent(partnerId)}`)),
  })
}
