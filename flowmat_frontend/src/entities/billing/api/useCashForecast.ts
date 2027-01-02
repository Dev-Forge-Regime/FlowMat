import { useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** In whole won: `invoiced` is the balance of invoices, `estimated` what is not invoiced yet, with tax. */
export interface CashFlowDto {
  invoicedIn: number
  estimatedIn: number
  invoicedOut: number
  estimatedOut: number
  /** Monthly expenses not written yet (ADR-122); absent from a server before it. */
  plannedOut?: number
}

/** Money expected in and out by week (docs/architecture/adr/ADR-112-cash-forecast.md). */
export interface CashForecastDto {
  today: string
  overdue: CashFlowDto
  weeks: { from: string; to: string; flow: CashFlowDto }[]
  later: CashFlowDto
  undated: CashFlowDto
  /** Received or paid already and on no invoice; in none of the others. */
  unappliedIn: number
  unappliedOut: number
  unpricedLines: number
  /** The reader may not see company expenses, so none is in the figures. */
  plansLeftOut?: boolean
}

export function useCashForecastQuery(projectId: string, weeks: number) {
  return useQuery<CashForecastDto>({
    queryKey: ['cash-forecast', projectId, weeks],
    enabled: Boolean(projectId),
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CashForecastDto>>(
      `/cash-forecast?projectId=${encodeURIComponent(projectId)}&weeks=${weeks}`)),
  })
}
