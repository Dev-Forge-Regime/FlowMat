import { useMutation, useQueryClient } from '@tanstack/react-query'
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
