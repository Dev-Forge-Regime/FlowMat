import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse, unwrapApiVoidResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** One deposit as the bank file shows it (docs/architecture/adr/ADR-073-bank-deposits.md); the server reads the date and amount. */
export interface BankDepositRowInput {
  receivedOn: string
  amount: string
  depositor: string
  memo: string
  /** The customer chosen on the screen; null to match by the depositor's name. */
  partnerId: string | null
  /** Sent only when true: record it although a payment like it is already there (ADR-073 decision 6). */
  allowDuplicate?: boolean
  /** Sent only when true: not to be recorded, as when the file shows the money going back (ADR-100). */
  skip?: boolean
}

export type BankDepositStatus = 'match' | 'ambiguous' | 'unmatched' | 'error' | 'recorded' | 'already' | 'duplicate'
  | 'skipped'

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
  /** The customer was picked from what was remembered for the depositor's name (ADR-093). */
  remembered?: boolean
  /** A suggestion, remembered or by part of the name, recorded only once a person confirms it. */
  needsConfirmation?: boolean
  /** A payment already there with this customer, day and amount. Absent from a server before it. */
  duplicateOf?: string | null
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
      client.invalidateQueries({ queryKey: ['bank-depositors', projectId] }),
    ]),
  })
}

/** A depositor name a person tied to a customer (docs/architecture/adr/ADR-093-bank-depositor-memory.md). */
export interface DepositorMemoryDto {
  memoryId: string
  depositor: string
  partnerId: string
  partnerName: string
  active: boolean
  updatedAt: string
}

/** The remembered names, read while the list is open, and forgetting one. */
export function useDepositorMemory(projectId: string, open: boolean) {
  const client = useQueryClient()
  const key = ['bank-depositors', projectId]
  return {
    list: useQuery<DepositorMemoryDto[]>({
      queryKey: key,
      enabled: open,
      queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<DepositorMemoryDto[]>>(
        `/customer-payments/bank-import/depositors?projectId=${encodeURIComponent(projectId)}`)),
    }),
    forget: useMutation({
      mutationFn: async (memoryId: string) => unwrapApiVoidResponse(await httpClient.delete<ApiEnvelope<null>>(
        `/customer-payments/bank-import/depositors/${encodeURIComponent(memoryId)}?projectId=${encodeURIComponent(projectId)}`)),
      onSuccess: () => client.invalidateQueries({ queryKey: key }),
    }),
  }
}
