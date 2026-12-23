import { useMutation, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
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
    ]),
  })
}
