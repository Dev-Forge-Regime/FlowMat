import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** The modules a project turns on (docs/architecture/adr/ADR-059-editions.md); version 0 is everything on, not yet chosen. */
export interface ProjectEditionDto {
  projectId: string
  erp: boolean
  mes: boolean
  flow: boolean
  version: number
  updatedBy: string | null
  updatedAt: string | null
  /** The products that moved to a service of their own; what FlowMat shows of them is old (ADR-124). */
  moves?: ProductMoveDto[]
}

export interface ProductMoveDto {
  product: EditionModule | 'crm'
  movedAt: string
  /** Where it is now; empty when the server was not told. */
  url: string | null
}

export type EditionModule = 'erp' | 'mes' | 'flow'

export interface EditionChoice {
  erp: boolean
  mes: boolean
  flow: boolean
}

/** The three ways to use FlowMat a new project can start from (ADR-059 decision 5). */
export const EDITION_PRESETS: Record<'all' | 'erp' | 'mes', EditionChoice> = {
  all: { erp: true, mes: true, flow: true },
  erp: { erp: true, mes: false, flow: false },
  mes: { erp: false, mes: true, flow: true },
}

/** Whether the module is on; while the edition is unknown (loading, or a server without editions) everything is. */
export function editionAllows(edition: Pick<ProjectEditionDto, EditionModule> | null | undefined, module: EditionModule | undefined): boolean {
  return !module || !edition || edition[module]
}

export const projectEditionKey = (projectId: string) => ['project-edition', projectId]

export function useProjectEditionQuery(projectId: string) {
  return useQuery<ProjectEditionDto>({
    queryKey: projectEditionKey(projectId),
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ProjectEditionDto>>(
      `/projects/${encodeURIComponent(projectId)}/edition`)),
  })
}

export async function saveProjectEdition(projectId: string, choice: EditionChoice, expectedVersion: number) {
  return unwrapApiResponse(await httpClient.put<ApiEnvelope<ProjectEditionDto>>(`/projects/${encodeURIComponent(projectId)}/edition`,
    { ...choice, expectedVersion }))
}

export function useSaveProjectEdition(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ choice, expectedVersion }: { choice: EditionChoice; expectedVersion: number }) =>
      saveProjectEdition(projectId, choice, expectedVersion),
    onSuccess: (saved) => client.setQueryData(projectEditionKey(projectId), saved),
  })
}
