import { useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

export type TradeSide = 'sales' | 'purchase'
export type TradeBy = 'partner' | 'item' | 'partner_item'
export type TradeBeside = 'before' | 'year'

/** No item and no quantity by partner, no partner by item (docs/architecture/adr/ADR-121-trade-status.md). */
export interface TradeRowDto {
  partnerId: string | null
  partnerName: string | null
  itemId: string | null
  itemCode: string | null
  itemName: string | null
  unitCode: string | null
  quantity: number | null
  supplyAmount: number
  earlierQuantity: number | null
  earlierSupplyAmount: number
}

export interface TradeStatusDto {
  from: string
  to: string
  earlierFrom: string
  earlierTo: string
  supplyAmount: number
  earlierSupplyAmount: number
  rows: TradeRowDto[]
}

export interface TradeDocumentDto {
  kind: 'invoice' | 'credit'
  invoiceId: string
  number: string
  issueDate: string
  partnerName: string
  quantity: number | null
  supplyAmount: number
}

export interface TradePeriod {
  side: TradeSide
  from: string
  to: string
}

// Invoices and credit notes change it, and so do months ahead of them: read again each time it is opened.
export function useTradeStatusQuery(projectId: string, period: TradePeriod, by: TradeBy, beside: TradeBeside, enabled: boolean) {
  return useQuery<TradeStatusDto>({
    queryKey: ['trade-status', projectId, period, by, beside],
    enabled: Boolean(projectId) && enabled,
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<TradeStatusDto>>(
      `/trade-status?${new URLSearchParams({ projectId, ...period, by, beside }).toString()}`)),
  })
}

/** The documents behind a row. */
export function useTradeDocumentsQuery(projectId: string, period: TradePeriod, row: TradeRowDto) {
  const of = { ...(row.partnerId ? { partnerId: row.partnerId } : {}), ...(row.itemId ? { itemId: row.itemId } : {}),
    ...(row.itemId && row.unitCode ? { unitCode: row.unitCode } : {}) }
  return useQuery<{ documents: TradeDocumentDto[]; more: boolean }>({
    queryKey: ['trade-status', projectId, 'documents', period, of],
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<{ documents: TradeDocumentDto[]; more: boolean }>>(
      `/trade-status/documents?${new URLSearchParams({ projectId, ...period, ...of }).toString()}`)),
  })
}
