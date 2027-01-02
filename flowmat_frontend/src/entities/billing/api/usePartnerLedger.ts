import { useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

export type LedgerSide = 'receivable' | 'payable'

export type LedgerKind = 'invoice' | 'credit_note' | 'write_off' | 'payment' | 'refund' | 'purchase_invoice' | 'supplier_payment'
  | 'offset' | 'opening_balance'
  | 'purchase_credit_note' | 'supplier_refund'

/** One thing that changed the balance (docs/architecture/adr/ADR-099-partner-ledger.md). */
export interface LedgerEntryDto {
  date: string
  kind: LedgerKind
  number: string
  relatedNumber: string | null
  /** Takes an earlier entry back, dated the day it was cancelled. */
  cancellation: boolean
  /** Was taken back later. */
  cancelled: boolean
  increase: number
  decrease: number
  balance: number
}

export interface PartnerLedgerDto {
  partnerId: string
  partnerName: string
  side: LedgerSide
  from: string | null
  to: string
  openingBalance: number
  entries: LedgerEntryDto[]
  closingBalance: number
  current: { balance: number; invoiceBalance: number; unapplied: number; unusedReturnCredit: number }
}

export function usePartnerLedgerQuery(projectId: string, partnerId: string, side: LedgerSide, from: string, to: string) {
  return useQuery<PartnerLedgerDto>({
    queryKey: ['partner-ledger', projectId, partnerId, side, from, to],
    enabled: Boolean(projectId && partnerId) && (!from || !to || from <= to),
    // A statement is checked against another's books: always read anew.
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PartnerLedgerDto>>(
      `/partner-ledger?${new URLSearchParams({ projectId, partnerId, side, ...(from ? { from } : {}), ...(to ? { to } : {}) })}`)),
  })
}

/** Every customer's statement over a period (docs/architecture/adr/ADR-125-month-end-batch.md decision 6). */
export interface CustomerStatementsDto {
  from: string | null
  to: string
  statements: { partnerId: string; partnerName: string; openingBalance: number; entries: LedgerEntryDto[]; closingBalance: number }[]
  /** Customers in use with nothing in the period and no balance. */
  nothing: number
}

export function useCustomerStatementsQuery(projectId: string, from: string, to: string) {
  return useQuery<CustomerStatementsDto>({
    queryKey: ['partner-ledger', projectId, 'statements', from, to],
    enabled: Boolean(projectId && from && to) && from <= to,
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CustomerStatementsDto>>(
      `/partner-ledger/statements?${new URLSearchParams({ projectId, from, to })}`)),
  })
}
