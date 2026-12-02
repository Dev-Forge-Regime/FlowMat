import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import type { PlanConfirmation, PlanPreview, PlanTarget } from '../../production/api/usePlanPreview'

/** An output port that brings an item on a published flow (docs/architecture/adr/ADR-055-order-to-plan.md decision 1). */
export interface PlanTargetDto {
  workflowId: string
  workflowName: string | null
  revisionId: string
  revisionNo: number
  processId: string
  processName: string | null
  processIoId: string
  portName: string | null
  unit: string | null
  /** Nothing downstream takes from it: where the flow ends. */
  terminal: boolean
}

export function usePlanTargetsQuery(projectId: string, itemId: string | null) {
  return useQuery<PlanTargetDto[]>({
    queryKey: ['plan-targets', projectId, itemId],
    enabled: Boolean(projectId && itemId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PlanTargetDto[]>>(
      `/plan-targets?projectId=${encodeURIComponent(projectId)}&itemId=${encodeURIComponent(itemId ?? '')}`)),
  })
}

/**
 * Plans production for a sales order line through the flow's plan API (ADR-043): a preview, then a confirmation that names the
 * line as its demand, so the draft work order points at it; the order is read again to show it.
 */
export function useOrderLinePlan(projectId: string) {
  const client = useQueryClient()
  return {
    preview: useMutation({
      mutationFn: async ({ workflowId, target }: { workflowId: string; target: PlanTarget }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<PlanPreview>>(
          `/workflows/${encodeURIComponent(workflowId)}/plan-previews`, { target })),
    }),
    confirm: useMutation({
      mutationFn: async ({ workflowId, ...input }: { workflowId: string; target: PlanTarget; basis: PlanPreview['basis'];
        requestId: string; supplierName: string | null; demand: { type: 'sales_order_line'; id: string } }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<PlanConfirmation>>(
          `/workflows/${encodeURIComponent(workflowId)}/plan-confirmations`, input)),
      onSuccess: () => client.invalidateQueries({ queryKey: ['sales-orders', projectId] }),
    }),
  }
}

/**
 * What a line of a confirmed order still needs made (docs/architecture/adr/ADR-065-order-plan-suggestions.md): left to ship, less
 * what its open work orders will still make and the free stock it is first in line for (earliest due first); the rest is to plan.
 */
export interface PlanSuggestionDto {
  salesOrderId: string
  orderNumber: string
  partnerName: string
  dueDate: string | null
  lineId: string
  lineNo: number
  itemId: string
  itemCode: string
  itemName: string
  unitCode: string | null
  quantity: number
  shippedQuantity: number
  leftToShip: number
  /** What the line holds (ADR-066); absent from a server before it. */
  reservedQuantity?: number
  openWorkOrderQuantity: number
  fromStock: number
  toPlan: number
}

/**
 * The project's open order lines and what each still needs made; an order keeps only its own. Kept under the orders' key, so
 * whatever reloads the orders (confirming, shipping, planning) reloads these too.
 */
export function usePlanSuggestionsQuery(projectId: string, salesOrderId?: string, enabled = true) {
  return useQuery<PlanSuggestionDto[]>({
    queryKey: ['sales-orders', projectId, 'plan-suggestions', salesOrderId ?? ''],
    enabled: Boolean(projectId) && enabled,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PlanSuggestionDto[]>>(
      `/sales-order-plan-suggestions?projectId=${encodeURIComponent(projectId)}`
        + (salesOrderId ? `&salesOrderId=${encodeURIComponent(salesOrderId)}` : ''))),
  })
}
