import { useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** One work order's place in an order of the equipment's work; start and end are null when it does not fit. */
export interface SequencePlacementDto {
  workOrderNumber: string
  start: string | null
  end: string | null
  changeoverMinutes: number
  lateMinutes: number | null
  lateBasis: 'due_date' | 'planned_end'
}

export interface SequenceBaselineDto {
  order: string[]
  changeoverMinutes: number
  lateMinutes: number
  /** How many do not fit before the snapshot's horizon; totals are not comparable then. */
  unplaced: number
  placements: SequencePlacementDto[]
}

export interface SequenceJobDto {
  workOrderId: string
  workOrderNumber: string
  item: string
  /** Running: it stays first in every order. */
  fixed: boolean
}

/** The part of the server's snapshot this screen reads (docs/architecture/adr/ADR-039-work-order-sequence-optimizer.md). */
export interface SequenceSnapshotDto {
  equipmentId: string
  from: string
  horizonEnd: string
  jobs: SequenceJobDto[]
  leftOut: { workOrderNumber: string; reason: string }[]
  /** The order as planned. */
  plan: SequenceBaselineDto
  /** The order the current changeover rule suggests (docs/domain/equipment-load.md Q3). */
  currentRule: SequenceBaselineDto
}

export function useSequenceSnapshotQuery(projectId: string, equipmentId: string, from: string) {
  return useQuery<SequenceSnapshotDto>({
    // Under 'equipment-load', so what refreshes the load board refreshes this too.
    queryKey: ['equipment-load', projectId, 'sequence', equipmentId, from],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SequenceSnapshotDto>>(
      `/equipment-load/sequence-snapshot?projectId=${encodeURIComponent(projectId)}`
      + `&equipmentId=${encodeURIComponent(equipmentId)}&from=${encodeURIComponent(from)}`)),
    enabled: Boolean(projectId && equipmentId),
    staleTime: 0,
  })
}
