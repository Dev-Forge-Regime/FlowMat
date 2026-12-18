import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** CRM-lite (docs/architecture/adr/ADR-060-crm-lite.md). */
export interface CrmContactDto {
  contactId: string
  projectId: string
  partnerId: string
  partnerName: string | null
  contactName: string
  jobTitle: string | null
  phone: string | null
  email: string | null
  note: string | null
  active: boolean
  version: number
}

export type ActivityKind = 'call' | 'meeting' | 'email' | 'visit' | 'note'

export interface CrmActivityDto {
  activityId: string
  projectId: string
  partnerId: string
  partnerName: string | null
  contactId: string | null
  contactName: string | null
  opportunityId: string | null
  opportunityNumber: string | null
  kind: ActivityKind
  happenedOn: string
  summary: string
  nextStep: string | null
  nextStepOn: string | null
  nextStepDone: boolean
  createdBy: string
  createdAt: string
}

export type OpportunityStage = 'lead' | 'qualified' | 'proposal' | 'won' | 'lost'

/** One item a deal is for (ADR-060 decision 8); the code, name and unit are the item's as it is now. */
export interface OpportunityLineDto {
  lineNo: number
  itemId: string
  itemCode: string | null
  itemName: string | null
  unitCode: string | null
  quantity: number
  unitPrice: number
  lineValue: number
}

export interface OpportunityDto {
  opportunityId: string
  projectId: string
  opportunityNumber: string
  partnerId: string
  partnerName: string | null
  title: string
  stage: OpportunityStage
  /** With lines, their total in whole won. */
  expectedAmount: number | null
  /** How likely it is to be won, a whole percent; null when not judged. */
  probability: number | null
  /** expectedAmount × probability, rounded down to whole won; null when either is not known. */
  weightedAmount: number | null
  expectedCloseOn: string | null
  ownerId: string | null
  lostReason: string | null
  note: string | null
  salesOrderId: string | null
  orderNumber: string | null
  orderStatus: 'quote' | 'confirmed' | 'closed' | 'cancelled' | null
  lines: OpportunityLineDto[]
  version: number
}

export interface OpportunityLineInput {
  itemId: string
  quantity: number
  unitPrice: number
}

export interface ContactInput {
  partnerId: string
  contactName: string
  jobTitle: string | null
  phone: string | null
  email: string | null
  note: string | null
  active: boolean | null
}

export interface ActivityInput {
  partnerId: string
  contactId: string | null
  opportunityId: string | null
  kind: ActivityKind
  happenedOn: string
  summary: string
  nextStep: string | null
  nextStepOn: string | null
}

export interface OpportunityInput {
  partnerId: string
  title: string
  stage: OpportunityStage | null
  expectedAmount: number | null
  probability: number | null
  expectedCloseOn: string | null
  lostReason: string | null
  note: string | null
  /** Left out, the lines stay as they are; empty takes them all off. */
  lines?: OpportunityLineInput[]
}

const keys = {
  contacts: (projectId: string) => ['crm-contacts', projectId],
  activities: (projectId: string) => ['crm-activities', projectId],
  followUps: (projectId: string) => ['crm-follow-ups', projectId],
  opportunities: (projectId: string) => ['opportunities', projectId],
}

function list<T>(key: unknown[], path: string, enabled: boolean) {
  return { queryKey: key, enabled, queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<T[]>>(path)) }
}

export function useCrmContactsQuery(projectId: string) {
  return useQuery<CrmContactDto[]>(list(keys.contacts(projectId), `/crm-contacts?projectId=${encodeURIComponent(projectId)}`, Boolean(projectId)))
}

export function useCrmActivitiesQuery(projectId: string) {
  return useQuery<CrmActivityDto[]>(list(keys.activities(projectId), `/crm-activities?projectId=${encodeURIComponent(projectId)}`,
    Boolean(projectId)))
}

export function useCrmFollowUpsQuery(projectId: string) {
  return useQuery<CrmActivityDto[]>(list(keys.followUps(projectId), `/crm-follow-ups?projectId=${encodeURIComponent(projectId)}`,
    Boolean(projectId)))
}

export function useOpportunitiesQuery(projectId: string) {
  return useQuery<OpportunityDto[]>(list(keys.opportunities(projectId), `/opportunities?projectId=${encodeURIComponent(projectId)}`,
    Boolean(projectId)))
}

/** Links the quote an opportunity led to (ADR-060 decision 5); used by the sales screen after a quote is written from one. */
export async function linkQuote(opportunityId: string, salesOrderId: string): Promise<OpportunityDto> {
  return unwrapApiResponse(await httpClient.post<ApiEnvelope<OpportunityDto>>(`/opportunities/${encodeURIComponent(opportunityId)}/quote`,
    { salesOrderId }))
}

export function useCrmMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all(Object.values(keys).map((key) => client.invalidateQueries({ queryKey: key(projectId) })))
  const post = async <T>(path: string, body: unknown) => unwrapApiResponse(await httpClient.post<ApiEnvelope<T>>(path, body))
  const put = async <T>(path: string, body: unknown) => unwrapApiResponse(await httpClient.put<ApiEnvelope<T>>(path, body))
  return {
    addContact: useMutation({ mutationFn: (input: ContactInput) => post<CrmContactDto>('/crm-contacts', { projectId, ...input }), onSuccess: refresh }),
    changeContact: useMutation({
      mutationFn: ({ contactId, input, expectedVersion }: { contactId: string; input: ContactInput; expectedVersion: number }) =>
        put<CrmContactDto>(`/crm-contacts/${encodeURIComponent(contactId)}`, { projectId, ...input, expectedVersion }),
      onSuccess: refresh,
    }),
    log: useMutation({ mutationFn: (input: ActivityInput) => post<CrmActivityDto>('/crm-activities', { projectId, ...input }), onSuccess: refresh }),
    done: useMutation({
      mutationFn: (activityId: string) => post<CrmActivityDto>(`/crm-activities/${encodeURIComponent(activityId)}/done`, {}),
      onSuccess: refresh,
    }),
    open: useMutation({ mutationFn: (input: OpportunityInput) => post<OpportunityDto>('/opportunities', { projectId, ...input }), onSuccess: refresh }),
    change: useMutation({
      mutationFn: ({ opportunityId, input, expectedVersion }: { opportunityId: string; input: OpportunityInput; expectedVersion: number }) =>
        put<OpportunityDto>(`/opportunities/${encodeURIComponent(opportunityId)}`, { projectId, ...input, expectedVersion }),
      onSuccess: refresh,
    }),
  }
}
