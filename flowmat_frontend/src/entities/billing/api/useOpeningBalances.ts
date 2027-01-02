import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import type { LedgerSide } from './usePartnerLedger'

/** A line as typed or read from a sheet (docs/architecture/adr/ADR-126-opening-balances.md). */
export interface OpeningRowInput {
  partnerCode?: string
  businessNumber?: string
  partnerName?: string
  amount?: string
  /** The old document's date; the last day of the old books when blank. */
  date?: string
  /** From the partner's payment terms when blank. */
  dueDate?: string
  /** The old document's number. */
  reference?: string
  note?: string
}

export interface OpeningResultDto {
  dryRun: boolean
  entered: number
  totalAmount: number
  refused: number
  rows: { row: number; outcome: 'entered' | 'already' | 'nothing' | 'refused'; partnerId: string | null; partnerName: string | null
    amount: number | null; date: string | null; dueDate: string | null; reference: string | null; number: string | null
    message: string | null }[]
}

/** One that was entered; kept as the sales or purchase invoice with this id. */
export interface OpeningBalanceDto {
  invoiceId: string
  number: string
  partnerId: string
  partnerName: string
  date: string
  dueDate: string
  amount: number
  balance: number
  reference: string | null
  note: string | null
  cancelled: boolean
  cancelReason: string | null
}

// Under the invoices' own key, so what changes them reads these again too.
const sideKey = (projectId: string, side: LedgerSide) => [side === 'receivable' ? 'sales-invoices' : 'purchase-invoices', projectId]

export function useOpeningBalancesQuery(projectId: string, side: LedgerSide) {
  return useQuery<OpeningBalanceDto[]>({
    queryKey: [...sideKey(projectId, side), 'opening'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<OpeningBalanceDto[]>>(
      `/opening-balances?${new URLSearchParams({ projectId, side })}`)),
  })
}

export function useEnterOpeningBalances(projectId: string, side: LedgerSide) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: { asOf: string; rows: OpeningRowInput[]; dryRun: boolean; requestId: string | null }) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<OpeningResultDto>>('/opening-balances', { projectId, side, ...input })),
    onSuccess: (told) => told.dryRun ? undefined : Promise.all([
      client.invalidateQueries({ queryKey: sideKey(projectId, side) }),
      client.invalidateQueries({ queryKey: [side === 'receivable' ? 'receivables' : 'payables', projectId] }),
    ]),
  })
}
