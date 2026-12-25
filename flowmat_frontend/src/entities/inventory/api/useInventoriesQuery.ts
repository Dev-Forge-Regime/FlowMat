import { useQueries, useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope, InventoryDto } from '../../../shared/types/api'

async function fetchInventories(projectId: string, itemId?: string): Promise<InventoryDto[]> {
  const envelope = await httpClient.get<ApiEnvelope<InventoryDto[]>>(
    `/inventories?projectId=${encodeURIComponent(projectId)}${itemId ? `&itemId=${encodeURIComponent(itemId)}` : ''}`,
  )
  return unwrapApiResponse(envelope)
}

export function useInventoriesQuery(projectId: string) {
  return useQuery<InventoryDto[]>({
    queryKey: ['inventories', projectId],
    queryFn: () => fetchInventories(projectId),
    enabled: Boolean(projectId),
  })
}

const itemStock = (projectId: string, itemId: string) => ({
  queryKey: ['inventories', projectId, 'item', itemId],
  queryFn: () => fetchInventories(projectId, itemId),
  enabled: Boolean(projectId && itemId),
})

/** Every stock record of one item (docs/architecture/adr/ADR-103-list-paging.md). */
export function useItemStockQuery(projectId: string, itemId: string) {
  return useQuery<InventoryDto[]>(itemStock(projectId, itemId))
}

/** The stock records of a few items together; what is not in yet, or could not be read, is left out. */
export function useStockOfItems(projectId: string, itemIds: string[]): InventoryDto[] {
  return useQueries({
    queries: [...new Set(itemIds)].map((itemId) => itemStock(projectId, itemId)),
    combine: (results) => results.flatMap((one) => one.data ?? []),
  })
}

/** Sums over all of a project's stock records; the value leaves out the `uncosted` ones, of items without a unit cost. */
export interface InventoryTotalsDto {
  records: number
  value: number
  uncosted: number
  low: number
}

export function useInventoryTotalsQuery(projectId: string) {
  return useQuery<InventoryTotalsDto>({
    queryKey: ['inventories', projectId, 'totals'],
    queryFn: async () => unwrapApiResponse(
      await httpClient.get<ApiEnvelope<InventoryTotalsDto>>(`/inventories/totals?projectId=${encodeURIComponent(projectId)}`)),
    enabled: Boolean(projectId),
  })
}
