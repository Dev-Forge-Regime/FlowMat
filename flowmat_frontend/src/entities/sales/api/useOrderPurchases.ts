import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** An item of the order: what it needs, where that comes from, and what is left to buy. The supplier is the usual one. */
export interface OrderNeedDto {
  itemId: string
  itemCode: string
  itemName: string
  unitCode: string | null
  need: number
  fromStock: number
  fromPurchases: number
  toBuy: number
  /** What the project has on order of the item with no day, or late. */
  undatedPurchases: number
  supplierId: string | null
  supplierName: string | null
  unitPrice: number | null
}

/** An item bought for the order, as its purchase order is now; the quantities are null when it was taken off. */
export interface BoughtDto {
  purchaseOrderId: string
  orderNumber: string
  supplierName: string
  status: string
  itemId: string
  itemCode: string
  askedQuantity: number
  quantity: number | null
  receivedQuantity: number | null
  expectedDate: string | null
}

/** docs/architecture/adr/ADR-115-purchase-from-order.md */
export interface OrderPurchasesDto {
  salesOrderId: string
  orderNumber: string
  status: string
  /** How many items were bought so far; sent back as `seen`. */
  bought: number
  items: OrderNeedDto[]
  purchases: BoughtDto[]
}

export interface OrderPurchaseInput {
  /** The same id for a repeat of this request, so a lost answer does not buy twice. */
  requestId: string
  seen: number
  lines: { itemId: string; supplierId: string; quantity: number }[]
}

const path = (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/purchases`
/** Under the orders' key, so what reloads them reloads this. */
const key = (projectId: string, salesOrderId: string) => ['sales-orders', projectId, 'purchases', salesOrderId]

export function useOrderPurchasesQuery(projectId: string, salesOrderId: string) {
  return useQuery<OrderPurchasesDto>({
    queryKey: key(projectId, salesOrderId),
    enabled: Boolean(projectId && salesOrderId),
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<OrderPurchasesDto>>(path(salesOrderId))),
  })
}

export function useBuyForOrder(projectId: string, salesOrderId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: OrderPurchaseInput) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<OrderPurchasesDto>>(path(salesOrderId), input)),
    onSuccess: async (answer) => {
      client.setQueryData(key(projectId, salesOrderId), answer)
      await client.invalidateQueries({ queryKey: ['purchase-orders', projectId] })
    },
  })
}
