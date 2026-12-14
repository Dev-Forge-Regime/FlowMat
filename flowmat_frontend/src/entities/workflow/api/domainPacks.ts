import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** A node type of a domain pack this server carries (docs/architecture/adr/ADR-083-domain-pack-format.md). */
export interface DomainPackNodeType {
  nodeTypeId: string
  title: string
  description: string | null
  executorId: string | null
  executorVersion: string | null
}

/** The newest version's node types, with every version the server carries (ADR-085). */
export interface DomainPack {
  packId: string
  version: string
  versions: string[]
  formatVersion: number
  title: string
  description: string | null
  nodeTypes: DomainPackNodeType[]
}

export function useDomainPacks() {
  return useQuery({
    queryKey: ['domain-packs'],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<DomainPack[]>>('/domain-packs')),
    staleTime: 5 * 60_000,
  })
}

export interface AddPackNodeInput {
  workflowId: string
  packId: string
  /** The version shown; without it the server takes the pack's first version. */
  packVersion: string
  nodeTypeId: string
  posX?: number
  posY?: number
}

/** Makes the node with its ports, policy and executor in one request, then reloads the canvas. */
export function useAddPackNode() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ workflowId, ...body }: AddPackNodeInput) => unwrapApiResponse(
      await httpClient.post<ApiEnvelope<{ process: { processId: string } }>>(
        `/workflows/${encodeURIComponent(workflowId)}/pack-nodes`, body)),
    onSuccess: async (_node, input) => {
      await queryClient.invalidateQueries({ queryKey: ['workflow-canvas', input.workflowId] })
      await queryClient.invalidateQueries({ queryKey: ['workflow', input.workflowId] })
    },
  })
}
