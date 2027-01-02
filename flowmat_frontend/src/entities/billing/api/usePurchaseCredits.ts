import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** A supplier's credit note off one purchase invoice (docs/architecture/adr/ADR-107-purchase-credit-notes.md). */
export interface PurchaseCreditNoteDto {
  creditNoteId: string
  creditNumber: string
  status: 'recorded' | 'cancelled'
  invoiceId: string
  issueDate: string
  supplierCreditNumber: string | null
  supplyAmount: number
  taxAmount: number
  totalAmount: number
  reason: string
  freesReceipts: boolean
}

export interface PurchaseCreditLineDto {
  lineId: string
  lineNo: number
  orderNumber: string
  itemCode: string
  itemName: string
  supplyAmount: number
  creditedAmount: number
  leftAmount: number
}

export interface PurchaseCreditPreviewDto {
  supplyAmount: number
  taxAmount: number
  totalAmount: number
  owed: number
  shortfall: number
  wholeInvoice: boolean
  releases: { paymentId: string; paymentNumber: string; paidOn: string; onInvoice: number; amount: number }[]
}

export interface PurchaseCreditNoteInput {
  invoiceId: string
  issueDate: string
  reason: string
  supplierCreditNumber: string | null
  supplierTotal: number | null
  lines: { invoiceLineId: string; supplyAmount: number }[]
  credits: { returnId: string; amount: number }[]
  releases: { paymentId: string; amount: number }[]
  freeReceipts: boolean
  confirmSeparate: boolean
}

export interface SupplierRefundDto {
  refundId: string
  refundNumber: string
  status: 'recorded' | 'cancelled'
  paymentNumber: string
  refundedOn: string
  partnerName: string
  amount: number
  method: 'bank_transfer' | 'cash' | 'other'
  reason: string
}

export interface SupplierRefundInput {
  paymentId: string
  refundedOn: string
  amount: number | null
  method: SupplierRefundDto['method']
  reason: string
}

export function usePurchaseCreditNotesQuery(projectId: string, invoiceId: string) {
  return useQuery<PurchaseCreditNoteDto[]>({
    queryKey: ['purchase-credit-notes', projectId, invoiceId],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseCreditNoteDto[]>>(
      `/purchase-credit-notes?projectId=${encodeURIComponent(projectId)}&invoiceId=${encodeURIComponent(invoiceId)}`)),
  })
}

export function usePurchaseCreditLinesQuery(projectId: string, invoiceId: string) {
  return useQuery<PurchaseCreditLineDto[]>({
    queryKey: ['purchase-credit-notes', projectId, invoiceId, 'lines'],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseCreditLineDto[]>>(
      `/purchase-invoices/${encodeURIComponent(invoiceId)}/credit-lines`)),
  })
}

/** What these lines would come to and which payments would come off; not asked while there is no line. */
export function usePurchaseCreditPreviewQuery(projectId: string, invoiceId: string, lines: PurchaseCreditNoteInput['lines']) {
  return useQuery<PurchaseCreditPreviewDto>({
    queryKey: ['purchase-credit-notes', projectId, invoiceId, 'preview', lines],
    enabled: lines.length > 0,
    queryFn: async () => unwrapApiResponse(await httpClient.post<ApiEnvelope<PurchaseCreditPreviewDto>>(
      '/purchase-credit-notes/preview', { invoiceId, lines })),
  })
}

/** Money suppliers gave back, a page at a time; `q` is looked for in both numbers, the supplier and the reason (ADR-103). */
export function useSupplierRefundPages(projectId: string, q: string) {
  return usePagedList<SupplierRefundDto>(['supplier-refunds', projectId], '/supplier-refunds', projectId, q ? { q } : {})
}

export function usePurchaseCreditMutations(projectId: string) {
  const client = useQueryClient()
  // Refused too: what stood in the way has changed, and the screen should show it.
  const refresh = () => Promise.all(['purchase-credit-notes', 'supplier-refunds', 'purchase-invoices', 'supplier-payments', 'payables',
    'supplier-credits', 'purchase-candidates', 'purchase-unbilled'].map((key) => client.invalidateQueries({ queryKey: [key, projectId] })))
  const post = async <T>(path: string, body: unknown) => unwrapApiResponse(await httpClient.post<ApiEnvelope<T>>(path, body))
  return {
    record: useMutation({
      mutationFn: (input: PurchaseCreditNoteInput & { requestId: string }) => post<PurchaseCreditNoteDto>('/purchase-credit-notes', input),
      onSettled: refresh,
    }),
    cancel: useMutation({
      mutationFn: ({ creditNoteId, reason }: { creditNoteId: string; reason: string }) =>
        post<PurchaseCreditNoteDto>(`/purchase-credit-notes/${encodeURIComponent(creditNoteId)}/cancel`, { reason }),
      onSettled: refresh,
    }),
    refund: useMutation({
      mutationFn: (input: SupplierRefundInput & { requestId: string }) => post<SupplierRefundDto>('/supplier-refunds', input),
      onSettled: refresh,
    }),
    cancelRefund: useMutation({
      mutationFn: ({ refundId, reason }: { refundId: string; reason: string }) =>
        post<SupplierRefundDto>(`/supplier-refunds/${encodeURIComponent(refundId)}/cancel`, { reason }),
      onSettled: refresh,
    }),
  }
}
