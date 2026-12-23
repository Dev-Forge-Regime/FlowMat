import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** An executor this server carries (docs/architecture/adr/ADR-082-node-executor-spi.md). */
export interface NodeExecutorDescriptor {
  executorId: string
  version: string
  kind: string
  sideEffects: string
  timeoutSeconds: number
  title: string
  /** Why the server cannot run it now (e.g. webhooks turned off), or null. */
  unavailableReason: string | null
  /** The fields of its settings, for a form (ADR-096); empty or absent when it describes none. */
  settings?: ExecutorSetting[]
}

export interface ExecutorSetting {
  name: string
  label: string
  type: 'CHOICE' | 'INTEGER' | 'NUMBER' | 'JSON'
  required: boolean
  min: number | null
  max: number | null
  choices: Array<{ value: string; label: string }>
  /** The field is part of the settings only while {@link dependsOn} holds one of {@link dependsOnValues}. */
  dependsOn: string | null
  dependsOnValues: string[]
}

/** A node's executor and its settings; executorId null when the node has none. */
export interface ProcessExecutor {
  processId: string
  executorId: string | null
  executorVersion: string | null
  config: Record<string, unknown> | null
  version: number
  /** What the domain pack's node type set, when the node came from one and still runs that executor. */
  packDefault?: { packId: string; packVersion: string; nodeTypeId: string; config: Record<string, unknown> } | null
}

const executorKey = (processId: string) => ['process-executor', processId] as const
const executorPath = (processId: string) => `/processes/${encodeURIComponent(processId)}/executor`

export function useNodeExecutors(enabled = true) {
  return useQuery({
    queryKey: ['node-executors'],
    enabled,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<NodeExecutorDescriptor[]>>('/node-executors')),
  })
}

export function useProcessExecutor(processId: string) {
  return useQuery({
    queryKey: executorKey(processId),
    enabled: Boolean(processId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ProcessExecutor>>(executorPath(processId))),
  })
}

/** Those of the processes whose executor may change another system, once the server has said; empty until then. */
export function useExternalExecutors(processIds: string[]): string[] {
  const descriptors = useNodeExecutors(processIds.length > 0)
  const chosen = useQueries({ queries: processIds.map((processId) => ({
    queryKey: executorKey(processId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ProcessExecutor>>(executorPath(processId))),
  })) })
  const external = new Set((descriptors.data ?? [])
    .filter((descriptor) => descriptor.sideEffects.toLowerCase() === 'external').map((descriptor) => descriptor.executorId))
  return processIds.filter((_, index) => external.has(chosen[index].data?.executorId ?? ''))
}

export interface SaveProcessExecutorInput {
  executorId: string | null
  config: Record<string, unknown> | null
  expectedVersion: number
}

/** Sets, replaces or (executorId null) removes the node's executor. A stale expectedVersion is 409. */
export function useSaveProcessExecutor(processId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: SaveProcessExecutorInput) =>
      unwrapApiResponse(await httpClient.put<ApiEnvelope<ProcessExecutor>>(executorPath(processId), input)),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: executorKey(processId) })
    },
  })
}
