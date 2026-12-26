import { useQueries, useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { errorStatus } from '../../../shared/lib/errorMessage'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope, InventoryDto } from '../../../shared/types/api'

async function fetchInventories(projectId: string, itemId?: string, location?: string): Promise<InventoryDto[]> {
  const envelope = await httpClient.get<ApiEnvelope<InventoryDto[]>>(
    `/inventories?projectId=${encodeURIComponent(projectId)}${itemId ? `&itemId=${encodeURIComponent(itemId)}` : ''}${location ? `&location=${encodeURIComponent(location)}` : ''}`,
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

/** Every stock record of an item, of a listed place with the places inside it, or of both; of the whole project without them. */
export function useScopedStockQuery(projectId: string, scope: { itemId: string; location: string }, enabled: boolean) {
  return useQuery<InventoryDto[]>({
    queryKey: ['inventories', projectId, 'scope', scope],
    queryFn: () => fetchInventories(projectId, scope.itemId, scope.location),
    enabled: Boolean(projectId) && enabled,
  })
}

/** What every listed place holds, the places inside it counted too, and the places stock names that are not listed (ADR-103). */
export interface StockByPlaceDto {
  places: {
    locationId: string
    records: number
    items: number
    /** Records at the place itself whose item asks for another storage condition, and those items. */
    mismatched: number
    condition: string | null
    wanting: { itemId: string; itemCode: string; storageCondition: string }[]
  }[]
  unlisted: string[]
}

export const stockByPlaceKey = (projectId: string) => ['inventories', projectId, 'places'] as const

export function useStockByPlaceQuery(projectId: string) {
  return useQuery<StockByPlaceDto>({
    queryKey: stockByPlaceKey(projectId),
    queryFn: async () => unwrapApiResponse(
      await httpClient.get<ApiEnvelope<StockByPlaceDto>>(`/storage-locations/stock?projectId=${encodeURIComponent(projectId)}`)),
    enabled: Boolean(projectId),
    // An item's storage condition may have been changed on another tab since.
    refetchOnMount: 'always',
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

/** Stock records a page at a time, oldest first; `q` is looked for in the place, the LOT number and the item (ADR-103). */
export function useStockPages(projectId: string, filter: { itemId: string; low: boolean; q: string }) {
  return usePagedList<InventoryDto>(['inventories', projectId], '/inventories', projectId, {
    ...(filter.itemId && { itemId: filter.itemId }), ...(filter.low && { low: 'true' }), ...(filter.q && { q: filter.q }),
  })
}

async function fetchStockRecord(inventoryId: string): Promise<InventoryDto> {
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<InventoryDto>>(`/inventories/${encodeURIComponent(inventoryId)}`))
}

const READ_TOGETHER = 5

/** The stock records with these ids, read a few at a time; one that is gone is left out. */
export function useNamedStockQuery(projectId: string, inventoryIds: string[]) {
  const ids = [...new Set(inventoryIds)].sort()
  return useQuery<InventoryDto[]>({
    queryKey: ['inventories', projectId, 'named', ids],
    queryFn: async ({ signal }) => {
      const found: InventoryDto[] = []
      for (let from = 0; from < ids.length; from += READ_TOGETHER) {
        signal.throwIfAborted()
        const some = await Promise.all(ids.slice(from, from + READ_TOGETHER).map((id) => fetchStockRecord(id).catch((error: unknown) => {
          if (errorStatus(error) === 404) return null
          throw error
        })))
        found.push(...some.filter((one) => one !== null))
      }
      return found
    },
    enabled: Boolean(projectId) && ids.length > 0,
  })
}

/** One stock record, whatever page it is on; `known` shows until it is read. */
export function useStockRecordQuery(projectId: string, inventoryId: string | null, known?: InventoryDto) {
  return useQuery<InventoryDto>({
    queryKey: ['inventories', projectId, 'one', inventoryId],
    queryFn: () => fetchStockRecord(inventoryId ?? ''),
    enabled: Boolean(projectId && inventoryId),
    placeholderData: known?.inventoryId === inventoryId ? known : undefined,
  })
}
