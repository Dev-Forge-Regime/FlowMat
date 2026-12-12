import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
}

/** A node's executor and its settings; executorId null when the node has none. */
export interface ProcessExecutor {
  processId: string
  executorId: string | null
  executorVersion: string | null
  config: Record<string, unknown> | null
  version: number
}

const executorKey = (processId: string) => ['process-executor', processId] as const
const executorPath = (processId: string) => `/processes/${encodeURIComponent(processId)}/executor`

export function useNodeExecutors() {
  return useQuery({
    queryKey: ['node-executors'],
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
