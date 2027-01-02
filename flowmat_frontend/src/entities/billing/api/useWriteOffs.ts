import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** 받지 못할 돈을 전표에서 떼어 낸 것(docs/architecture/adr/ADR-075-bad-debt.md). */
export interface WriteOffDto {
  writeOffId: string
  writeOffNumber: string
  status: 'issued' | 'cancelled'
  invoiceId: string
  invoiceNumber: string | null
  writtenOffOn: string
  partnerName: string
  amount: number
  reason: string
  cancelReason: string | null
}

export interface WriteOffInput {
  invoiceId: string
  writtenOffOn: string
  /** null은 남은 받을 돈 전부다. */
  amount: number | null
  reason: string
  requestId: string
}

/** 한 전표의 대손. */
export function useWriteOffsQuery(projectId: string, invoiceId: string) {
  return useQuery<WriteOffDto[]>({
    queryKey: ['sales-write-offs', projectId, invoiceId],
    enabled: Boolean(projectId && invoiceId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<WriteOffDto[]>>(
      `/sales-write-offs?projectId=${encodeURIComponent(projectId)}&invoiceId=${encodeURIComponent(invoiceId)}`)),
  })
}

/** 대손과 그 취소는 받을 돈을 바꾼다; 전표와 미수를 다시 읽는다. */
export function useWriteOffMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['sales-write-offs', projectId] }),
    client.invalidateQueries({ queryKey: ['sales-invoices', projectId] }),
    client.invalidateQueries({ queryKey: ['receivables', projectId] }),
  ])
  return {
    writeOff: useMutation({
      mutationFn: async (input: WriteOffInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<WriteOffDto>>('/sales-write-offs', input)),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ writeOffId, reason }: { writeOffId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<WriteOffDto>>(
          `/sales-write-offs/${encodeURIComponent(writeOffId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}
