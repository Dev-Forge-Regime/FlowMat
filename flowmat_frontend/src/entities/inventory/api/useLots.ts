import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import { newRequestId } from '../../../shared/lib/requestId'
import type { ApiEnvelope, InventoryTransactionDto, LotDto, LotRecallDto, LotRecallQuarantineResultDto, LotTraceDto } from '../../../shared/types/api'

export function useLotsQuery(projectId: string) {
  return useQuery<LotDto[]>({
    queryKey: ['lots', projectId],
    queryFn: async () =>
      unwrapApiResponse(await httpClient.get<ApiEnvelope<LotDto[]>>(`/lots?projectId=${encodeURIComponent(projectId)}`)),
    enabled: Boolean(projectId),
  })
}

/** LOTs that are not closed, a page at a time, newest first; `q` is looked for in the LOT number and the item (ADR-103). */
export function useOpenLotPages(projectId: string, q: string) {
  return usePagedList<LotDto>(['lots', projectId], '/lots', projectId, { status: 'open', ...(q && { q }) })
}

const itemLots = (projectId: string, itemId: string) => ({
  queryKey: ['lots', projectId, 'item', itemId],
  queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<LotDto[]>>(
    `/lots?projectId=${encodeURIComponent(projectId)}&itemId=${encodeURIComponent(itemId)}`)),
  enabled: Boolean(projectId && itemId),
})

/** Every LOT of one item, newest first (docs/architecture/adr/ADR-103-list-paging.md). */
export function useItemLotsQuery(projectId: string, itemId: string) {
  return useQuery<LotDto[]>(itemLots(projectId, itemId))
}

/** The LOTs of a few items together; what is not in yet, or could not be read, is left out. */
export function useLotsOfItems(projectId: string, itemIds: string[]): LotDto[] {
  return useQueries({
    queries: [...new Set(itemIds)].map((itemId) => itemLots(projectId, itemId)),
    combine: (results) => results.flatMap((one) => one.data ?? []),
  })
}

export function useLotTraceQuery(lotId: string | null, direction: 'backward' | 'forward') {
  return useQuery<LotTraceDto>({
    queryKey: ['lot-trace', lotId, direction],
    queryFn: async () =>
      unwrapApiResponse(
        await httpClient.get<ApiEnvelope<LotTraceDto>>(`/lots/${encodeURIComponent(lotId ?? '')}/trace?direction=${direction}`),
      ),
    enabled: Boolean(lotId),
  })
}

function useInvalidateStock(projectId: string) {
  const queryClient = useQueryClient()
  return async () => {
    // A first load still in flight may have read the list before this change. TanStack folds a refetch into such a
    // load instead of restarting it (it only restarts loads that already have data), so drop it first.
    await queryClient.cancelQueries({ queryKey: ['lots', projectId] })
    await queryClient.cancelQueries({ queryKey: ['inventories', projectId] })
    void queryClient.invalidateQueries({ queryKey: ['lots', projectId] })
    void queryClient.invalidateQueries({ queryKey: ['inventories', projectId] })
  }
}

export function useCreateLotMutation(projectId: string) {
  const onSuccess = useInvalidateStock(projectId)
  return useMutation({
    mutationFn: async (input: { itemId: string; lotNo: string; expiryDate?: string }) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<LotDto>>('/lots', { projectId, ...input })),
    onSuccess,
  })
}

/** Releases a LOT that waits for its receipt checks; the server refuses while a required check is missing or failed. */
export function useReleaseLotMutation(projectId: string) {
  const onSuccess = useInvalidateStock(projectId)
  const client = useQueryClient()
  return useMutation({
    // checkedStandards 0: released without any required receipt check (docs/domain/lot-release.md R7).
    mutationFn: async (lotId: string) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<{ lotId: string; lotNo: string; lotStatus: string; checkedStandards?: number }>>(
        `/lots/${encodeURIComponent(lotId)}/release`, {})),
    onSuccess: async (_result, lotId) => {
      await onSuccess()
      void client.invalidateQueries({ queryKey: ['lot-release-history', lotId] })
    },
  })
}

/** A LOT's release history with its closing and reopening, newest first (docs/domain/lot-release.md R8-R9). */
export interface LotReleaseHistoryDto {
  lotId: string
  events: {
    action: 'released' | 'held' | 'closed' | 'reopened'
    at: string
    by: string
    stockRows: number
    /** The LOT's status after closing or reopening. */
    status?: string | null
  }[]
}

export function useLotReleaseHistoryQuery(lotId: string) {
  return useQuery<LotReleaseHistoryDto>({
    queryKey: ['lot-release-history', lotId],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<LotReleaseHistoryDto>>(
      `/lots/${encodeURIComponent(lotId)}/release-history`)),
    enabled: Boolean(lotId),
    retry: false,
  })
}

/** Opens a closed LOT again; project owners only (docs/domain/lot-release.md). */
export function useReopenLotMutation(projectId: string) {
  const onSuccess = useInvalidateStock(projectId)
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (lotId: string) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<LotDto>>(`/lots/${encodeURIComponent(lotId)}/reopen`, {})),
    onSuccess: async (_result, lotId) => {
      await onSuccess()
      void client.invalidateQueries({ queryKey: ['lot-release-history', lotId] })
    },
  })
}

export function useCloseLotMutation(projectId: string) {
  const onSuccess = useInvalidateStock(projectId)
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (lotId: string) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<LotDto>>(`/lots/${encodeURIComponent(lotId)}/close`, {})),
    onSuccess: async (_result, lotId) => {
      await onSuccess()
      void client.invalidateQueries({ queryKey: ['lot-release-history', lotId] })
    },
  })
}

/**
 * Quarantine or release stock (a whole LOT when the record has one). Each click sends a fresh requestId, so a
 * double-submitted click is rejected by the server instead of applied twice.
 */
export function useQuarantineMutation(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ inventoryId, release }: { inventoryId: string; release: boolean }) =>
      unwrapApiResponse(
        await httpClient.post<ApiEnvelope<InventoryTransactionDto>>('/inventory-transactions', {
          inventoryId,
          transactionType: release ? 'unquarantine' : 'quarantine',
          requestId: newRequestId(),
        }),
      ),
    onSuccess: (transaction) => {
      void queryClient.invalidateQueries({ queryKey: ['inventories', projectId] })
      void queryClient.invalidateQueries({ queryKey: ['lots', projectId] })
      void queryClient.invalidateQueries({ queryKey: ['inventory-transactions', transaction.inventoryId] })
    },
  })
}

/** A suspect LOT and what it went into (docs/domain/lot-recall.md); under ['lots', projectId] so stock changes refresh it. */
export function useLotRecallQuery(projectId: string, lotId: string, enabled: boolean) {
  return useQuery<LotRecallDto>({
    queryKey: ['lots', projectId, 'recall', lotId],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<LotRecallDto>>(`/lots/${encodeURIComponent(lotId)}/recall`)),
    enabled: Boolean(projectId && lotId) && enabled,
  })
}

/** Quarantines the suspect LOT and everything made from it, all together. */
export function useRecallQuarantineMutation(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ lotId, reason }: { lotId: string; reason: string }) =>
      unwrapApiResponse(
        await httpClient.post<ApiEnvelope<LotRecallQuarantineResultDto>>(`/lots/${encodeURIComponent(lotId)}/recall/quarantine`, { reason }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lots', projectId] })
      void queryClient.invalidateQueries({ queryKey: ['inventories', projectId] })
      void queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] })
    },
  })
}
