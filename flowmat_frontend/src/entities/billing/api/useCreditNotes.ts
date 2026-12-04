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

/** What customer returns took off an issued invoice; amounts are whole won and positive. */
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
  lines: { lineId: string; lineNo: number; returnId: string; returnNumber: string; itemCode: string; itemName: string;
    unitCode: string | null; quantity: number; unitPrice: number; supplyAmount: number }[]
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
}

export interface CreditNoteInput {
  invoiceId: string
  returnIds: string[]
  issueDate: string
  reason: string
  /** The same id for a repeat of this request, so a lost answer does not issue twice. */
  requestId: string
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
    client.invalidateQueries({ queryKey: ['sales-invoices', projectId] }),
    client.invalidateQueries({ queryKey: ['receivables', projectId] }),
  ])
  return {
    issue: useMutation({
      mutationFn: async (input: CreditNoteInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<CreditNoteDto>>('/sales-credit-notes', input)),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ creditNoteId, reason }: { creditNoteId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<CreditNoteDto>>(
          `/sales-credit-notes/${encodeURIComponent(creditNoteId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}
