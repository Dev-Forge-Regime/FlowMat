import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** Which months are closed (docs/architecture/adr/ADR-102-month-close.md); months are like 2041-09. */
export interface PeriodCloseDto {
  closedThrough: string | null
  latestClosable: string
  canManage: boolean
  history: { action: 'close' | 'reopen'; closedThrough: string | null; reason: string | null; actedBy: string; actedAt: string }[]
}

/** What the months about to close hold; fromMonth is null when no month is closed yet. */
export interface PeriodClosePreviewDto {
  fromMonth: string | null
  throughMonth: string
  salesInvoices: { count: number; total: number }
  purchaseInvoices: { count: number; total: number }
  customerPayments: { count: number; total: number }
  supplierPayments: { count: number; total: number }
  unbilledReceipts: number
  /** ADR-107; absent from a server before it. */
  purchaseCreditNotes?: { count: number; total: number }
  /** ADR-122; null for a reader who may not see them, absent from a server before it. */
  companyExpenses?: { count: number; total: number } | null
}

export interface PeriodCloseInput {
  throughMonth: string | null
  reason: string | null
  requestId: string
}

export function usePeriodCloseQuery(projectId: string) {
  return useQuery<PeriodCloseDto>({
    queryKey: ['period-close', projectId],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PeriodCloseDto>>(
      `/period-closes?projectId=${encodeURIComponent(projectId)}`)),
  })
}

export function usePeriodClosePreviewQuery(projectId: string, throughMonth: string | null) {
  return useQuery<PeriodClosePreviewDto>({
    queryKey: ['period-close-preview', projectId, throughMonth],
    enabled: Boolean(projectId && throughMonth),
    // Read afresh each time it is looked at: it is what is about to be closed.
    gcTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PeriodClosePreviewDto>>(
      `/period-closes/preview?projectId=${encodeURIComponent(projectId)}&throughMonth=${encodeURIComponent(throughMonth ?? '')}`)),
  })
}

export function usePeriodCloseMutations(projectId: string) {
  const client = useQueryClient()
  const send = (path: string) => async (input: PeriodCloseInput) =>
    unwrapApiResponse(await httpClient.post<ApiEnvelope<PeriodCloseDto>>(path, { projectId, ...input }))
  const refresh = () => client.invalidateQueries({ queryKey: ['period-close', projectId] })
  return {
    close: useMutation({ mutationFn: send('/period-closes'), onSuccess: refresh }),
    reopen: useMutation({ mutationFn: send('/period-closes/reopen'), onSuccess: refresh }),
  }
}
