import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type {
  ApiEnvelope,
  DefectCreateRequest,
  DefectDto,
  QualityInspectionCreateRequest,
  QualityInspectionDto,
  QualitySummaryDto,
} from '../../../shared/types/api'

/** Narrows quality records to one run, one LOT and/or one item. */
export interface QualityFilter {
  productionRunId?: string | null
  lotId?: string | null
  itemId?: string | null
}

function query(projectId: string, filter: QualityFilter, extra: Record<string, string> = {}) {
  const params = new URLSearchParams({ projectId, ...extra })
  if (filter.productionRunId) params.set('productionRunId', filter.productionRunId)
  if (filter.lotId) params.set('lotId', filter.lotId)
  if (filter.itemId) params.set('itemId', filter.itemId)
  return params.toString()
}

/** Inspections, newest first (docs/domain/quality-inspection.md); not loaded while {@code enabled} is false. */
export function useQualityInspectionsQuery(projectId: string, filter: QualityFilter, enabled = true) {
  return useQuery<QualityInspectionDto[]>({
    queryKey: ['quality-inspections', projectId, filter.productionRunId ?? null, filter.lotId ?? null, filter.itemId ?? null],
    queryFn: async () =>
      unwrapApiResponse(
        await httpClient.get<ApiEnvelope<QualityInspectionDto[]>>(`/quality-inspections?${query(projectId, filter)}`),
      ),
    enabled: Boolean(projectId) && enabled,
  })
}

/** Defects, newest first; unresolved ones only when {@code openOnly}. */
export function useDefectsQuery(projectId: string, filter: QualityFilter, openOnly = false) {
  return useQuery<DefectDto[]>({
    queryKey: ['defects', projectId, filter.productionRunId ?? null, filter.lotId ?? null, filter.itemId ?? null, openOnly],
    queryFn: async () =>
      unwrapApiResponse(
        await httpClient.get<ApiEnvelope<DefectDto[]>>(`/defects?${query(projectId, filter, { openOnly: String(openOnly) })}`),
      ),
    enabled: Boolean(projectId),
  })
}

/** Counts over the project's inspections and defects; {@code from} inclusive, ISO date-times (docs/domain/quality-inspection.md). */
export function useQualitySummaryQuery(projectId: string, from: string | null) {
  return useQuery<QualitySummaryDto>({
    queryKey: ['quality-summary', projectId, from],
    queryFn: async () => {
      const params = new URLSearchParams({ projectId })
      if (from) params.set('from', from)
      return unwrapApiResponse(await httpClient.get<ApiEnvelope<QualitySummaryDto>>(`/quality/summary?${params.toString()}`))
    },
    enabled: Boolean(projectId),
  })
}

/** A failed inspection can quarantine its LOT in the same request, so stock views refresh too when it asked to. */
export function useRecordInspectionMutation(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: Omit<QualityInspectionCreateRequest, 'projectId'>) =>
      unwrapApiResponse(
        await httpClient.post<ApiEnvelope<QualityInspectionDto>>('/quality-inspections', { projectId, ...body }),
      ),
    onSuccess: (_data, body) => {
      void queryClient.invalidateQueries({ queryKey: ['quality-inspections', projectId] })
      void queryClient.invalidateQueries({ queryKey: ['quality-summary', projectId] })
      // The LOT list can be asked for LOTs whose receipt checks are open.
      if (body.lotId) void queryClient.invalidateQueries({ queryKey: ['lots', projectId] })
      if (body.quarantineLot) {
        void queryClient.invalidateQueries({ queryKey: ['inventories', projectId] })
        void queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] })
      }
    },
  })
}

export function useLogDefectMutation(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: Omit<DefectCreateRequest, 'projectId'>) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<DefectDto>>('/defects', { projectId, ...body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['defects', projectId] })
      void queryClient.invalidateQueries({ queryKey: ['quality-summary', projectId] })
    },
  })
}

/** What resolving a defect sends; the scrap fields write defective stock off in the same request. */
export interface DefectResolution {
  actionTaken: string
  scrapInventoryId?: string
  scrapQuantity?: number
}

export function useResolveDefectMutation(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ defectLogId, ...resolution }: DefectResolution & { defectLogId: string }) =>
      unwrapApiResponse(
        await httpClient.post<ApiEnvelope<DefectDto>>(`/defects/${encodeURIComponent(defectLogId)}/resolve`, resolution),
      ),
    onSuccess: (_data, input) => {
      void queryClient.invalidateQueries({ queryKey: ['defects', projectId] })
      void queryClient.invalidateQueries({ queryKey: ['quality-summary', projectId] })
      if (input.scrapInventoryId) {
        void queryClient.invalidateQueries({ queryKey: ['inventories', projectId] })
        void queryClient.invalidateQueries({ queryKey: ['lots', projectId] })
        void queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] })
      }
    },
  })
}
