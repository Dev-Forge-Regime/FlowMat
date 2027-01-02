import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse, unwrapApiVoidResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** What a customer calls one of our items (docs/architecture/adr/ADR-119-customer-item-codes.md); no item code when it was deleted. */
export interface CustomerItemCodeDto {
  codeId: string
  partnerId: string
  itemId: string
  itemCode: string | null
  itemName: string | null
  customerItemCode: string
  customerItemName: string | null
  version: number
}

const key = (projectId: string, partnerId: string) => ['customer-item-codes', projectId, partnerId]

/** One customer's codes; asks nothing until a customer is chosen. */
export function useCustomerItemCodesQuery(projectId: string, partnerId: string) {
  return useQuery<CustomerItemCodeDto[]>({
    queryKey: key(projectId, partnerId),
    enabled: Boolean(projectId && partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CustomerItemCodeDto[]>>(
      `/customer-item-codes?projectId=${encodeURIComponent(projectId)}&partnerId=${encodeURIComponent(partnerId)}`)),
  })
}

export interface CustomerItemCodeInput {
  customerItemCode: string
  customerItemName: string | null
}

export function useCustomerItemCodeMutations(projectId: string, partnerId: string) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: key(projectId, partnerId) })
  const path = (codeId: string) => `/customer-item-codes/${encodeURIComponent(codeId)}`
  return {
    create: useMutation({
      mutationFn: async (input: CustomerItemCodeInput & { itemId: string }) => unwrapApiResponse(
        await httpClient.post<ApiEnvelope<CustomerItemCodeDto>>('/customer-item-codes', { projectId, partnerId, ...input })),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: async ({ codeId, ...input }: CustomerItemCodeInput & { codeId: string; expectedVersion: number }) => unwrapApiResponse(
        await httpClient.put<ApiEnvelope<CustomerItemCodeDto>>(path(codeId), input)),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: async (codeId: string) => unwrapApiVoidResponse(await httpClient.delete<ApiEnvelope<null>>(path(codeId))),
      onSuccess: refresh,
    }),
  }
}
