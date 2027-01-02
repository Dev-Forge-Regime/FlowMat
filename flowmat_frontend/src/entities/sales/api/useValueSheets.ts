import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import type { CustomerItemCodeDto } from './useCustomerItemCodes'
import type { SalesPriceDto } from './useSalesPrices'

/** The values that come from a sheet (docs/architecture/adr/ADR-127-price-sheets.md), by the path they are kept under. */
export type ValueSheet = 'sales-prices' | 'customer-item-codes' | 'supplier-items'

export interface SheetResultDto {
  dryRun: boolean
  added: number
  changed: number
  same: number
  refused: number
  rows: {
    line: number
    outcome: 'added' | 'changed' | 'same' | 'refused'
    partnerName: string | null
    itemCode: string | null
    itemName: string | null
    changes: { field: string; now: string | null; next: string | null }[]
    version: number | null
    message: string | null
  }[]
}

export function useValueSheetMutation(projectId: string, sheet: ValueSheet) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: { dryRun: boolean; rows: (Record<string, string | number | null>)[] }) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<SheetResultDto>>(`/${sheet}/sheet`, { projectId, ...input })),
    // After a lost answer too: some of it may have been saved.
    onSettled: (_told, _error, input) => input.dryRun ? undefined : client.invalidateQueries({ queryKey: [sheet, projectId] }),
  })
}

/** Every customer's prices or codes, read when they are exported. */
export async function fetchAllSalesPrices(projectId: string): Promise<SalesPriceDto[]> {
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesPriceDto[]>>(`/sales-prices?projectId=${encodeURIComponent(projectId)}`))
}

export async function fetchAllCustomerItemCodes(projectId: string): Promise<CustomerItemCodeDto[]> {
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<CustomerItemCodeDto[]>>(`/customer-item-codes?projectId=${encodeURIComponent(projectId)}`))
}

/** Every customer's prices, read anew each time they are about to be changed together. */
export function useAllSalesPricesQuery(projectId: string) {
  return useQuery<SalesPriceDto[]>({
    queryKey: ['sales-prices', projectId, 'all'],
    enabled: Boolean(projectId),
    staleTime: 0,
    queryFn: () => fetchAllSalesPrices(projectId),
  })
}

export interface PriceChangeInput {
  dryRun: boolean
  /** The first day the new prices hold; null for today. */
  from: string | null
  /** Only to look: what is saved are the rows' own new prices. */
  rule: { by: string; value: string; unit: string; round: string } | null
  rows: { priceId: string; version?: number | null; now?: string; unitPrice?: string }[]
}

/** Many prices at once (docs/architecture/adr/ADR-128-price-changes.md); an answer's line is the row's place from 1. */
export function usePriceChangeMutation(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: PriceChangeInput) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<SheetResultDto>>('/sales-prices/change', { projectId, ...input })),
    onSettled: (_told, _error, input) => input.dryRun ? undefined : Promise.all([
      client.invalidateQueries({ queryKey: ['sales-prices', projectId] }), client.invalidateQueries({ queryKey: ['sales-price-tiers', projectId] })]),
  })
}
