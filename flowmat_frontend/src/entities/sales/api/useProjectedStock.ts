import { useQueries } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** One change of an item's stock; `quantity` is below 0 when it leaves, and `balance` is null when the day is not known. */
export interface StockMoveDto {
  kind: 'order' | 'purchase'
  documentId: string
  number: string
  partnerName: string | null
  date: string | null
  documentDate: string | null
  quantity: number
  balance: number | null
}

/** An item's stock day by day (docs/architecture/adr/ADR-114-projected-stock.md). */
export interface ProjectedStockDto {
  itemId: string
  itemCode: string
  itemName: string
  unitCode: string | null
  today: string
  available: number
  moves: StockMoveDto[]
  /** Purchases late or with no day: in no balance. */
  uncertain: StockMoveDto[]
  shortOn: string | null
  quantity: number | null
  earliestShipOn: string | null
}

/** The day each quantity can leave; asked again every time it is opened. */
export function useProjectedStockQueries(projectId: string, asked: { itemId: string; quantity: number }[]) {
  return useQueries({
    queries: asked.map(({ itemId, quantity }) => ({
      queryKey: ['projected-stock', projectId, itemId, quantity],
      staleTime: 0,
      queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ProjectedStockDto>>(
        `/projected-stock?projectId=${encodeURIComponent(projectId)}&itemId=${encodeURIComponent(itemId)}&quantity=${quantity}`)),
    })),
  })
}
