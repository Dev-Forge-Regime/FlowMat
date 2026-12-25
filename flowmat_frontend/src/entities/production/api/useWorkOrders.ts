import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope, WorkOrderDto } from '../../../shared/types/api'

/** Editable fields of a draft work order (mirrors WorkOrderCreateRequest / WorkOrderUpdateRequest). */
export interface WorkOrderInput {
  workOrderTitle: string
  workflowId?: string
  targetItemId?: string
  targetQuantity?: number
  priority?: string
  plannedStartAt?: string
  plannedEndAt?: string
  instruction?: string
  assignedTo?: string
  /** BOM revision runs of this order plan their materials from; must be approved before the order is. */
  bomId?: string
  /** Link to the written work instruction (http or https); left out on an update, it is cleared. */
  instructionUrl?: string
  /** Optional BOM materials the order takes, by item (ADR-033); left out on an update, they stay as they are. */
  optionalItemIds?: string[]
  /** The date the order is promised for (YYYY-MM-DD); left out on an update, it is cleared. */
  dueDate?: string
  /** On an update: the version the edit was made on; the server answers 409 when the order changed since. */
  expectedVersion?: number
}

export type WorkOrderTransition = 'approve' | 'cancel' | 'complete'

/** How many orders a project has; open ones are neither completed nor cancelled, late ones are open past their planned end. */
export interface WorkOrderTotalsDto {
  total: number
  open: number
  inProgress: number
  late: number
}

/** The orders a page at a time, newest first; `q` is looked for in the number and the title (ADR-103). */
export function useWorkOrderPages(projectId: string, filter: { status: string; q: string }) {
  return usePagedList<WorkOrderDto>(['work-orders', projectId], '/work-orders', projectId, {
    ...(filter.status && { status: filter.status }), ...(filter.q && { q: filter.q }),
  })
}

/** Every order neither completed nor cancelled, newest first. */
export function useProjectOpenWorkOrdersQuery(projectId: string) {
  return useQuery<WorkOrderDto[]>({
    queryKey: ['work-orders', projectId, 'open'],
    queryFn: async () => unwrapApiResponse(
      await httpClient.get<ApiEnvelope<WorkOrderDto[]>>(`/work-orders/open?projectId=${encodeURIComponent(projectId)}`)),
    enabled: Boolean(projectId),
  })
}

export function useWorkOrderTotalsQuery(projectId: string) {
  return useQuery<WorkOrderTotalsDto>({
    queryKey: ['work-orders', projectId, 'totals'],
    queryFn: async () => unwrapApiResponse(
      await httpClient.get<ApiEnvelope<WorkOrderTotalsDto>>(`/work-orders/totals?projectId=${encodeURIComponent(projectId)}`)),
    enabled: Boolean(projectId),
  })
}

function useInvalidateWorkOrders(projectId: string) {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: ['work-orders', projectId] })
}

export function useSaveWorkOrderMutation(projectId: string) {
  const onSuccess = useInvalidateWorkOrders(projectId)
  return useMutation({
    mutationFn: async ({ workOrderId, ...input }: WorkOrderInput & { workOrderId?: string }) =>
      unwrapApiResponse(
        workOrderId
          ? await httpClient.put<ApiEnvelope<WorkOrderDto>>(`/work-orders/${encodeURIComponent(workOrderId)}`, input)
          : await httpClient.post<ApiEnvelope<WorkOrderDto>>('/work-orders', { projectId, ...input }),
      ),
    onSuccess,
  })
}

/** approve/cancel need project owner access; complete needs every run of the order to be finished. */
export function useWorkOrderTransitionMutation(projectId: string) {
  const onSuccess = useInvalidateWorkOrders(projectId)
  return useMutation({
    mutationFn: async ({ workOrderId, action }: { workOrderId: string; action: WorkOrderTransition }) =>
      unwrapApiResponse(
        await httpClient.post<ApiEnvelope<WorkOrderDto>>(`/work-orders/${encodeURIComponent(workOrderId)}/${action}`, {}),
      ),
    onSuccess,
  })
}
