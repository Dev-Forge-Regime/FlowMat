import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope, DefectSeverity } from '../../../shared/types/api'

export type NcrStatus = 'open' | 'closed' | 'cancelled'
export type NcrDisposition = 'pending' | 'use_as_is' | 'rework' | 'scrap' | 'return_to_supplier'
export type NcrActionType = 'correction' | 'corrective' | 'preventive'

export interface NcrDefect {
  defectLogId: string
  defectType: string
  severity: DefectSeverity
  quantity: number
  itemCode: string | null
  lotNo: string | null
  resolved: boolean
}

export interface NcrAction {
  correctiveActionId: string
  actionNo: number
  actionType: NcrActionType
  description: string
  ownerId: string | null
  /** yyyy-MM-dd */
  dueDate: string | null
  status: 'open' | 'done' | 'cancelled'
  resultNote: string | null
  createdBy: string
  createdAt: string
  finishedBy: string | null
  finishedAt: string | null
  /** Open and past its due date. */
  overdue: boolean
}

/** A nonconformity report with its defects and actions (docs/domain/nonconformity.md). */
/** Whether a closed nonconformity's actions worked (docs/domain/nonconformity.md N12). */
export type NcrVerification = 'effective' | 'not_effective'

export interface NonconformityDto {
  nonconformityId: string
  projectId: string
  ncrNo: string
  title: string
  description: string | null
  severity: DefectSeverity
  status: NcrStatus
  itemId: string | null
  itemCode: string | null
  lotId: string | null
  lotNo: string | null
  productionRunId: string | null
  runNumber: string | null
  rootCause: string | null
  disposition: NcrDisposition
  raisedBy: string
  raisedAt: string
  closedBy: string | null
  closedAt: string | null
  closureNote: string | null
  /** Null until the closed nonconformity's actions are checked (N12). */
  verificationResult: NcrVerification | null
  verificationNote: string | null
  verifiedBy: string | null
  verifiedAt: string | null
  /** yyyy-MM-dd the closed nonconformity's actions are due to be checked by (N13); null when none was set. */
  verificationDueDate: string | null
  /** Closed, not checked, and that day has passed. */
  verificationOverdue: boolean
  defects: NcrDefect[]
  actions: NcrAction[]
  openActions: number
  overdueActions: number
}

export interface NcrCreateInput {
  title: string
  description: string | null
  /** Empty: the most severe of the defects. */
  severity: DefectSeverity | null
  defectLogIds: string[]
  /** What it is about when no defect says so, such as a follow-up of another nonconformity. */
  itemId?: string | null
  lotId?: string | null
  productionRunId?: string | null
}

export interface NcrUpdateInput {
  title?: string
  description?: string
  severity?: DefectSeverity
  rootCause?: string
  disposition?: NcrDisposition
}

export interface NcrActionInput {
  actionType: NcrActionType
  description: string
  ownerId: string | null
  dueDate: string | null
}

export const nonconformitiesKey = (projectId: string) => ['nonconformities', projectId] as const

/** A defect gathered on an open or closed nonconformity; a cancelled one lets its defects go. */
export interface NcrDefectLinkDto {
  defectLogId: string
  nonconformityId: string
  ncrNo: string
  status: NcrStatus
}

/** For the defects of one run or LOT; under the nonconformities key, so raising, cancelling or adding defects refreshes it too. */
export function useNcrDefectLinksQuery(projectId: string, about: { productionRunId?: string | null; lotId?: string | null }) {
  const { productionRunId, lotId } = about
  return useQuery<NcrDefectLinkDto[]>({
    queryKey: [...nonconformitiesKey(projectId), 'defect-links', productionRunId ?? null, lotId ?? null],
    queryFn: async () => {
      const params = new URLSearchParams({ projectId, ...(productionRunId && { productionRunId }), ...(lotId && { lotId }) })
      return unwrapApiResponse(await httpClient.get<ApiEnvelope<NcrDefectLinkDto[]>>(`/nonconformities/defect-links?${params.toString()}`))
    },
    enabled: Boolean(projectId),
  })
}

/** Every nonconformity of a status and disposition, or about a run, newest first; the list itself is read in pages (ADR-103). */
export function useNonconformitiesQuery(projectId: string, only: { status?: NcrStatus; disposition?: NcrDisposition; productionRunId?: string }) {
  return useQuery<NonconformityDto[]>({
    queryKey: [...nonconformitiesKey(projectId), 'only', only],
    queryFn: async () => {
      const params = new URLSearchParams({ projectId, ...only })
      return unwrapApiResponse(await httpClient.get<ApiEnvelope<NonconformityDto[]>>(`/nonconformities?${params.toString()}`))
    },
    enabled: Boolean(projectId),
  })
}

/** A page at a time, newest first; `q` is looked for in the number, the title, the LOT number and the item. */
export function useNonconformityPages(projectId: string, filter: { status: NcrStatus | ''; q: string }) {
  return usePagedList<NonconformityDto>(nonconformitiesKey(projectId), '/nonconformities', projectId,
    { ...(filter.status && { status: filter.status }), ...(filter.q && { q: filter.q }) })
}

/** One nonconformity, whatever page it is on; `known` shows until it is read. */
export function useNonconformityQuery(projectId: string, nonconformityId: string | null, known?: NonconformityDto) {
  return useQuery<NonconformityDto>({
    queryKey: [...nonconformitiesKey(projectId), 'one', nonconformityId],
    queryFn: async () => unwrapApiResponse(
      await httpClient.get<ApiEnvelope<NonconformityDto>>(`/nonconformities/${encodeURIComponent(nonconformityId ?? '')}`)),
    enabled: Boolean(projectId && nonconformityId),
    placeholderData: known?.nonconformityId === nonconformityId ? known : undefined,
  })
}

/** Every change answers with the whole nonconformity and refreshes the lists. */
export function useNonconformityMutations(projectId: string) {
  const queryClient = useQueryClient()
  const onSuccess = async () => {
    // A first load still in flight may have read the list before this change; TanStack would fold the refetch into it.
    await queryClient.cancelQueries({ queryKey: nonconformitiesKey(projectId) })
    void queryClient.invalidateQueries({ queryKey: nonconformitiesKey(projectId) })
  }
  const path = (id: string) => `/nonconformities/${encodeURIComponent(id)}`
  const post = async (url: string, body: unknown) =>
    unwrapApiResponse(await httpClient.post<ApiEnvelope<NonconformityDto>>(url, body))
  const create = useMutation({
    mutationFn: (input: NcrCreateInput) => post('/nonconformities', { projectId, ...input }),
    onSuccess,
  })
  const update = useMutation({
    mutationFn: async ({ id, input }: { id: string; input: NcrUpdateInput }) =>
      unwrapApiResponse(await httpClient.put<ApiEnvelope<NonconformityDto>>(path(id), input)),
    onSuccess,
  })
  const addDefects = useMutation({
    mutationFn: ({ id, defectLogIds }: { id: string; defectLogIds: string[] }) => post(`${path(id)}/defects`, { defectLogIds }),
    onSuccess,
  })
  const addAction = useMutation({
    mutationFn: ({ id, input }: { id: string; input: NcrActionInput }) => post(`${path(id)}/actions`, input),
    onSuccess,
  })
  const finishAction = useMutation({
    mutationFn: ({ id, actionId, done, note }: { id: string; actionId: string; done: boolean; note: string }) =>
      post(`${path(id)}/actions/${encodeURIComponent(actionId)}/${done ? 'complete' : 'cancel'}`, { note }),
    onSuccess,
  })
  const close = useMutation({
    mutationFn: ({ id, note, verificationDueDate }: { id: string; note: string; verificationDueDate: string | null }) =>
      post(`${path(id)}/close`, { note, verificationDueDate }),
    onSuccess,
  })
  const cancel = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => post(`${path(id)}/cancel`, { note }),
    onSuccess,
  })
  const verify = useMutation({
    mutationFn: ({ id, result, note }: { id: string; result: NcrVerification; note: string | null }) =>
      post(`${path(id)}/verify`, { result, note }),
    onSuccess,
  })
  const setVerificationDue = useMutation({
    mutationFn: async ({ id, verificationDueDate }: { id: string; verificationDueDate: string | null }) =>
      unwrapApiResponse(await httpClient.put<ApiEnvelope<NonconformityDto>>(`${path(id)}/verification-due`, { verificationDueDate })),
    onSuccess,
  })
  return { create, update, addDefects, addAction, finishAction, close, cancel, verify, setVerificationDue }
}
