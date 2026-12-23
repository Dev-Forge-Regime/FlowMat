import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse, unwrapApiVoidResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** One withdrawal as the bank file shows it (docs/architecture/adr/ADR-095-bank-withdrawals.md). */
export interface BankWithdrawalRowInput {
  paidOn: string
  amount: string
  payee: string
  memo: string
  /** The supplier the person picked; a row without one is not recorded. */
  partnerId: string | null
  /** Record it although a payment like it is already there. */
  allowDuplicate: boolean
}

export type BankWithdrawalStatus = 'match' | 'ambiguous' | 'unmatched' | 'error' | 'recorded' | 'already' | 'duplicate' | 'skipped'

export interface BankWithdrawalRowResult {
  row: number
  paidOn: string | null
  amount: number | null
  payee: string | null
  status: BankWithdrawalStatus
  partnerId: string | null
  partnerName: string | null
  candidates: { partnerId: string; partnerName: string }[]
  paymentNumber: string | null
  message: string | null
  needsConfirmation: boolean
  duplicateOf: string | null
  /** The supplier a person picked for this payee name before (ADR-097). Absent from a server before it. */
  remembered?: boolean
}

export interface BankWithdrawalImportDto {
  dryRun: boolean
  matched: number
  recorded: number
  already: number
  unmatched: number
  errors: number
  rows: BankWithdrawalRowResult[]
}

/** Checks a statement's withdrawals (dryRun) or records the picked ones; recording refreshes payments and what is owed. */
export function useBankWithdrawalImport(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ rows, dryRun }: { rows: BankWithdrawalRowInput[]; dryRun: boolean }) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<BankWithdrawalImportDto>>('/supplier-payments/bank-import',
        { projectId, dryRun, rows })),
    onSuccess: (result: BankWithdrawalImportDto) => result.dryRun ? Promise.resolve() : Promise.all([
      client.invalidateQueries({ queryKey: ['supplier-payments', projectId] }),
      client.invalidateQueries({ queryKey: ['purchase-invoices', projectId] }),
      client.invalidateQueries({ queryKey: ['payables', projectId] }),
      client.invalidateQueries({ queryKey: ['bank-payees', projectId] }),
    ]),
  })
}

/** A payee name a person tied to a supplier (docs/architecture/adr/ADR-097-bank-payee-memory.md). */
export interface PayeeMemoryDto {
  memoryId: string
  payee: string
  partnerId: string
  partnerName: string
  active: boolean
  updatedAt: string
}

/** The remembered names, read while the list is open, and forgetting one. */
export function usePayeeMemory(projectId: string, open: boolean) {
  const client = useQueryClient()
  const key = ['bank-payees', projectId]
  return {
    list: useQuery<PayeeMemoryDto[]>({
      queryKey: key,
      enabled: open,
      queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PayeeMemoryDto[]>>(
        `/supplier-payments/bank-import/payees?projectId=${encodeURIComponent(projectId)}`)),
    }),
    forget: useMutation({
      mutationFn: async (memoryId: string) => unwrapApiVoidResponse(await httpClient.delete<ApiEnvelope<null>>(
        `/supplier-payments/bank-import/payees/${encodeURIComponent(memoryId)}?projectId=${encodeURIComponent(projectId)}`)),
      onSuccess: () => client.invalidateQueries({ queryKey: key }),
    }),
  }
}
