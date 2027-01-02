import { useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

export type MarginBasis = 'production' | 'unit_cost' | 'mixed' | 'unknown'

/** 수주 하나가 보낸 것에서 번 것(docs/architecture/adr/ADR-077-sales-margins.md), 세전 원 단위. */
export interface SalesMarginDto {
  salesOrderId: string
  orderNumber: string
  partnerName: string
  status: string
  revenue: number
  /** The known part of the cost. */
  cost: number
  /** null while some shipped quantity has no cost. */
  margin: number | null
  costComplete: boolean
  lines: { orderLineId: string; lineNo: number; itemCode: string; itemName: string; unitCode: string | null; quantity: number;
    revenue: number; cost: number; costComplete: boolean; basis: MarginBasis
    /** The LOT numbers that left some of the line without a cost; left out when there are none. */
    unknownCostLots?: string[]
    /** Freight, duty and the like of the bought LOTs shipped, in cost already (ADR-117). */
    extraCost?: number
    /** Some of it was shipped without a LOT, so what it bears is not known and not in cost. */
    extraCostLeftOut?: boolean }[]
}

/** 기간 안에 보낸 수주의 손익; 열었을 때만 묻는다. 프로젝트 소유자만 본다. */
export function useSalesMarginsQuery(projectId: string, from: string, to: string, enabled: boolean) {
  return useQuery<SalesMarginDto[]>({
    queryKey: ['sales-margins', projectId, from, to],
    enabled: Boolean(projectId) && enabled,
    retry: false,
    queryFn: async () => {
      const query = new URLSearchParams({ projectId })
      if (from) query.set('from', from)
      if (to) query.set('to', to)
      return unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesMarginDto[]>>(`/sales-margins?${query.toString()}`))
    },
  })
}
