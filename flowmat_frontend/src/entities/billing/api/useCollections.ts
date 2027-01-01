import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

export const CONTACT_METHODS = ['phone', 'visit', 'email', 'letter', 'other'] as const
export type ContactMethod = typeof CONTACT_METHODS[number]

/** One time a customer was asked for money past due (docs/architecture/adr/ADR-113-overdue-follow-up.md). */
export interface CollectionContactDto {
  contactId: string
  partnerId: string
  contactedOn: string
  method: ContactMethod
  note: string | null
  /** What was past due when it was written down. */
  pastDueAmount: number
  promisedOn: string | null
  promisedAmount: number | null
  createdBy: string
  cancelledAt: string | null
  cancelReason: string | null
}

export interface OverdueCustomerDto {
  partnerId: string
  partnerName: string
  pastDueAmount: number
  pastDueInvoices: number
  oldestDueDate: string
  lastContact: CollectionContactDto | null
  /** The newest contact with a promise; a later one without does not undo it. */
  lastPromise: CollectionContactDto | null
  promiseBroken: boolean
}

export interface CollectionContactInput {
  partnerId: string
  contactedOn: string
  method: ContactMethod
  note: string | null
  promisedOn: string | null
  promisedAmount: number | null
  requestId: string
}

const overdueKey = (projectId: string) => ['overdue-customers', projectId]
const contactsKey = (projectId: string, partnerId: string) => ['collection-contacts', projectId, partnerId]

export function useOverdueCustomersQuery(projectId: string) {
  return useQuery<OverdueCustomerDto[]>({
    queryKey: overdueKey(projectId),
    enabled: Boolean(projectId),
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<OverdueCustomerDto[]>>(
      `/overdue-customers?projectId=${encodeURIComponent(projectId)}`)),
  })
}

export function useCollectionContactsQuery(projectId: string, partnerId: string) {
  return useQuery<CollectionContactDto[]>({
    queryKey: contactsKey(projectId, partnerId),
    enabled: Boolean(projectId && partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CollectionContactDto[]>>(
      `/collection-contacts?projectId=${encodeURIComponent(projectId)}&partnerId=${encodeURIComponent(partnerId)}`)),
  })
}

export function useCollectionMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = (contact: CollectionContactDto) => Promise.all([
    client.invalidateQueries({ queryKey: overdueKey(projectId) }),
    client.invalidateQueries({ queryKey: contactsKey(projectId, contact.partnerId) }),
  ])
  return {
    record: useMutation({
      mutationFn: async (input: CollectionContactInput) => unwrapApiResponse(
        await httpClient.post<ApiEnvelope<CollectionContactDto>>('/collection-contacts', { projectId, ...input })),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ contactId, reason }: { contactId: string; reason: string }) => unwrapApiResponse(
        await httpClient.post<ApiEnvelope<CollectionContactDto>>(`/collection-contacts/${encodeURIComponent(contactId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}
