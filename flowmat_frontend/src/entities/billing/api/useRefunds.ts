import { useMutation, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

export type RefundMethod = 'bank_transfer' | 'cash' | 'other'

/** 입금 가운데 어느 전표에도 없는 돈을 고객에게 돌려준 것(docs/architecture/adr/ADR-076-customer-refunds.md). */
export interface RefundDto {
  refundId: string
  refundNumber: string
  status: 'issued' | 'cancelled'
  paymentId: string
  paymentNumber: string | null
  refundedOn: string
  partnerName: string
  amount: number
  method: RefundMethod
  reason: string
  cancelReason: string | null
}

export interface RefundInput {
  paymentId: string
  refundedOn: string
  /** null은 그 입금에 남은 돈 전부다. */
  amount: number | null
  method: RefundMethod
  reason: string
  requestId: string
}

/** Refunds a page at a time; `q` is looked for in both numbers, the customer and the reason (ADR-103). */
export function useRefundPages(projectId: string, q: string) {
  return usePagedList<RefundDto>(['customer-refunds', projectId], '/customer-refunds', projectId, q ? { q } : {})
}

/** 환불과 그 취소는 입금에 남은 돈을 바꾼다; 입금과 미수를 다시 읽는다. */
export function useRefundMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['customer-refunds', projectId] }),
    client.invalidateQueries({ queryKey: ['customer-payments', projectId] }),
    client.invalidateQueries({ queryKey: ['receivables', projectId] }),
  ])
  return {
    refund: useMutation({
      mutationFn: async (input: RefundInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<RefundDto>>('/customer-refunds', input)),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ refundId, reason }: { refundId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<RefundDto>>(
          `/customer-refunds/${encodeURIComponent(refundId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}
