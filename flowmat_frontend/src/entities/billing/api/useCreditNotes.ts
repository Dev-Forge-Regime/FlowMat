import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** A return of an invoice's shipment that can be taken off it, at its unit price (docs/architecture/adr/ADR-070-sales-credit-notes.md). */
export interface CreditCandidateDto {
  returnId: string
  returnNumber: string
  returnedOn: string
  reason: string
  shipmentNumber: string
  itemCode: string
  itemName: string
  unitCode: string | null
  quantity: number
  unitPrice: number
  supplyAmount: number
}

/** An invoice line and how much of its supply amount a price reduction can still take off (ADR-094). */
export interface AllowanceLineDto {
  invoiceLineId: string
  lineNo: number
  shipmentNumber: string
  itemCode: string
  itemName: string
  unitCode: string | null
  quantity: number
  unitPrice: number
  supplyAmount: number
  creditedSupply: number
  leftSupply: number
}

export interface AllowanceInput {
  invoiceLineId: string
  supplyAmount: number
}

/** What customer returns or price reductions took off an issued invoice; amounts are whole won and positive. */
export interface CreditNoteDto {
  creditNoteId: string
  projectId: string
  creditNumber: string
  status: 'issued' | 'cancelled'
  invoiceId: string
  invoiceNumber: string | null
  issueDate: string
  partnerId: string
  partnerName: string
  taxType: string | null
  supplyAmount: number
  taxAmount: number
  totalAmount: number
  reason: string
  /** A price reduction's lines name no return, quantity or price. Absent from a server before ADR-094. */
  kind?: 'return' | 'allowance'
  lines: { lineId: string; lineNo: number; returnId: string | null; returnNumber: string | null; itemCode: string; itemName: string;
    unitCode: string | null; quantity: number | null; unitPrice: number | null; supplyAmount: number }[]
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
}

export interface CreditNoteInput {
  invoiceId: string
  /** Returns to credit, or `allowances`; never both. */
  returnIds?: string[]
  allowances?: AllowanceInput[]
  issueDate: string
  reason: string
  /** The same id for a repeat of this request, so a lost answer does not issue twice. */
  requestId: string
  /** Payments to take off the invoice first, when the credit is more than is still owed (ADR-092). */
  releases?: { paymentId: string; amount: number }[]
}

/** A credit note before it is issued: how much more than is owed it takes, and the payments that would make room. */
export interface CreditPreviewDto {
  supplyAmount: number
  taxAmount: number
  totalAmount: number
  owed: number
  shortfall: number
  releasable: boolean
  releases: { paymentId: string; paymentNumber: string; receivedOn: string; onInvoice: number; amount: number }[]
}

export function useCreditPreviewQuery(invoiceId: string, returnIds: string[], enabled: boolean) {
  const chosen = [...returnIds].sort()
  return useQuery<CreditPreviewDto>({
    queryKey: ['credit-preview', invoiceId, chosen.join(',')],
    enabled,
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.post<ApiEnvelope<CreditPreviewDto>>(
      '/sales-credit-notes/preview', { invoiceId, returnIds: chosen })),
  })
}

export function useAllowancePreviewQuery(invoiceId: string, allowances: AllowanceInput[], enabled: boolean) {
  return useQuery<CreditPreviewDto>({
    queryKey: ['credit-preview', invoiceId, 'allowances', allowances.map((one) => `${one.invoiceLineId}:${one.supplyAmount}`).join(',')],
    enabled,
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.post<ApiEnvelope<CreditPreviewDto>>(
      '/sales-credit-notes/preview', { invoiceId, allowances })),
  })
}

export function useAllowanceLinesQuery(invoiceId: string) {
  return useQuery<AllowanceLineDto[]>({
    queryKey: ['allowance-lines', invoiceId],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<AllowanceLineDto[]>>(
      `/sales-invoices/${encodeURIComponent(invoiceId)}/allowance-lines`)),
  })
}

export function useCreditCandidatesQuery(invoiceId: string | null) {
  return useQuery<CreditCandidateDto[]>({
    queryKey: ['credit-candidates', invoiceId ?? ''],
    enabled: Boolean(invoiceId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CreditCandidateDto[]>>(
      `/sales-invoices/${encodeURIComponent(invoiceId ?? '')}/credit-candidates`)),
  })
}

export function useCreditNotesQuery(projectId: string, invoiceId: string | null) {
  return useQuery<CreditNoteDto[]>({
    queryKey: ['sales-credit-notes', projectId, invoiceId ?? ''],
    enabled: Boolean(projectId && invoiceId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CreditNoteDto[]>>(
      `/sales-credit-notes?projectId=${encodeURIComponent(projectId)}&invoiceId=${encodeURIComponent(invoiceId ?? '')}`)),
  })
}

/** Issuing and cancelling change what the invoice owes; they reload the invoices, the receivables and what can be credited. */
export function useCreditNoteMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['sales-credit-notes', projectId] }),
    client.invalidateQueries({ queryKey: ['credit-candidates'] }),
    client.invalidateQueries({ queryKey: ['allowance-lines'] }),
    client.invalidateQueries({ queryKey: ['sales-invoices', projectId] }),
    client.invalidateQueries({ queryKey: ['receivables', projectId] }),
    client.invalidateQueries({ queryKey: ['credit-preview'] }),
    client.invalidateQueries({ queryKey: ['customer-payments', projectId] }),
  ])
  return {
    issue: useMutation({
      mutationFn: async (input: CreditNoteInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<CreditNoteDto>>('/sales-credit-notes', input)),
      onSuccess: refresh,
      // What is owed may have changed since the preview; show what would be released now.
      onError: () => client.invalidateQueries({ queryKey: ['credit-preview'] }),
    }),
    cancel: useMutation({
      mutationFn: async ({ creditNoteId, reason }: { creditNoteId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<CreditNoteDto>>(
          `/sales-credit-notes/${encodeURIComponent(creditNoteId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}
