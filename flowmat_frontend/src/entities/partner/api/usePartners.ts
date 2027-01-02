import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** A customer, a supplier or both of a project (docs/architecture/adr/ADR-051-partner.md). */
export interface PartnerDto {
  partnerId: string
  projectId: string
  partnerCode: string | null
  partnerName: string
  customer: boolean
  supplier: boolean
  /** Shown as 123-45-67890. */
  businessNumber: string | null
  representative: string | null
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  paymentTermsDays: number | null
  /** The most a customer may owe, in whole won; null for no limit (ADR-071). */
  creditLimit: number | null
  note: string | null
  active: boolean
  version: number
  createdBy: string
  createdAt: string
  updatedBy: string | null
  updatedAt: string | null
}

export interface PartnerInput {
  partnerCode: string | null
  partnerName: string
  customer: boolean
  supplier: boolean
  businessNumber: string | null
  representative: string | null
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  paymentTermsDays: number | null
  /** The most a customer may owe, in whole won; null for no limit (ADR-071). */
  creditLimit: number | null
  note: string | null
}

export type PartnerRole = 'customer' | 'supplier'

const key = (projectId: string) => ['partners', projectId]

/** All of a project's partners, switched-off ones included; the screen filters them. */
export function usePartnersQuery(projectId: string) {
  return useQuery<PartnerDto[]>({
    queryKey: key(projectId),
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PartnerDto[]>>(
      `/partners?projectId=${encodeURIComponent(projectId)}&includeInactive=true`)),
  })
}

/** All of a project's partners once, switched-off ones too, for something a person asked for, such as an export; a screen that shows them uses the query. */
export async function fetchPartners(projectId: string): Promise<PartnerDto[]> {
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<PartnerDto[]>>(
    `/partners?projectId=${encodeURIComponent(projectId)}&includeInactive=true`))
}

export function usePartnerMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: key(projectId) })
  return {
    create: useMutation({
      mutationFn: async (input: PartnerInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<PartnerDto>>('/partners', { projectId, ...input })),
      onSuccess: refresh,
    }),
    /** Sent whole, from the version the form was opened at; a partner changed meanwhile is refused with 409. */
    update: useMutation({
      mutationFn: async ({ partnerId, input, active, expectedVersion }:
        { partnerId: string; input: PartnerInput; active: boolean; expectedVersion: number }) =>
        unwrapApiResponse(await httpClient.put<ApiEnvelope<PartnerDto>>(`/partners/${encodeURIComponent(partnerId)}`,
          { ...input, active, expectedVersion })),
      onSuccess: refresh,
    }),
  }
}

/** One partner, for a document that shows its details (a delivery note). */
export function usePartnerQuery(partnerId: string | null) {
  return useQuery<PartnerDto>({
    queryKey: ['partner', partnerId],
    enabled: Boolean(partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PartnerDto>>(`/partners/${encodeURIComponent(partnerId ?? '')}`)),
  })
}

/** One file row for the import (docs/architecture/adr/ADR-063-partner-import.md); every value is text as it was in the file. */
export interface PartnerImportRowDto {
  partnerCode?: string
  partnerName?: string
  role?: string
  businessNumber?: string
  representative?: string
  contactName?: string
  phone?: string
  email?: string
  address?: string
  paymentTermsDays?: string
  note?: string
  active?: string
}

export interface PartnerImportResultDto {
  dryRun: boolean
  applied: boolean
  created: number
  updated: number
  unchanged: number
  errors: number
  skipped: number
  rows: { row: number; partnerCode: string | null; partnerName: string | null; action: 'create' | 'update' | 'unchanged' | 'error' | 'skipped'; message: string | null }[]
}

/** Checks a file (dryRun) or saves it, all rows or none; rows left out are neither checked nor saved. */
export function useImportPartnersMutation(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ rows, dryRun, skipRows }: { rows: PartnerImportRowDto[]; dryRun: boolean; skipRows?: number[] }) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<PartnerImportResultDto>>('/partners/import',
        { projectId, dryRun, rows, skipRows: skipRows ?? [] })),
    onSuccess: (result) => {
      if (result.applied) void client.invalidateQueries({ queryKey: key(projectId) })
    },
  })
}
