import { useMutation, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** One deposit as the bank file shows it (docs/architecture/adr/ADR-073-bank-deposits.md); the server reads the date and amount. */
export interface BankDepositRowInput {
  receivedOn: string
  amount: string
  depositor: string
  memo: string
  /** The customer chosen on the screen; null to match by the depositor's name. */
  partnerId: string | null
}

export type BankDepositStatus = 'match' | 'ambiguous' | 'unmatched' | 'error' | 'recorded' | 'already'

export interface BankDepositRowResult {
  row: number
  receivedOn: string | null
  amount: number | null
  depositor: string | null
  status: BankDepositStatus
  partnerId: string | null
  partnerName: string | null
  candidates: { partnerId: string; partnerName: string }[]
  paymentNumber: string | null
  message: string | null
}

export interface BankDepositImportDto {
  dryRun: boolean
  matched: number
  recorded: number
  already: number
  unmatched: number
  errors: number
  rows: BankDepositRowResult[]
}

/** Checks a statement's deposits (dryRun) or records the ones with a customer; recording refreshes payments and what is owed. */
export function useBankDepositImport(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ rows, dryRun }: { rows: BankDepositRowInput[]; dryRun: boolean }) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<BankDepositImportDto>>('/customer-payments/bank-import',
        { projectId, dryRun, rows })),
    onSuccess: (result: BankDepositImportDto) => result.dryRun ? Promise.resolve() : Promise.all([
      client.invalidateQueries({ queryKey: ['customer-payments', projectId] }),
      client.invalidateQueries({ queryKey: ['receivables', projectId] }),
      client.invalidateQueries({ queryKey: ['sales-invoices', projectId] }),
    ]),
  })
}
