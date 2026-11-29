import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

/** The company's own business details: the supplier on its invoices (docs/architecture/adr/ADR-056-sales-invoices.md). */
export interface BillingProfileDto {
  projectId: string
  companyName: string
  /** Shown as 123-45-67890. */
  businessNumber: string
  representative: string | null
  address: string | null
  businessType: string | null
  businessItem: string | null
  email: string | null
  version: number
  updatedBy: string
  updatedAt: string
}

export interface BillingProfileInput {
  companyName: string
  businessNumber: string
  representative: string | null
  address: string | null
  businessType: string | null
  businessItem: string | null
  email: string | null
}

export type TaxType = 'taxable' | 'zero_rated' | 'exempt'

/** A sales invoice in whole won, with both sides' details as issued. */
export interface SalesInvoiceDto {
  invoiceId: string
  projectId: string
  invoiceNumber: string
  status: 'issued' | 'cancelled'
  taxType: TaxType
  issueDate: string
  dueDate: string
  partnerId: string
  partnerName: string
  partnerBusinessNumber: string | null
  partnerRepresentative: string | null
  partnerAddress: string | null
  companyName: string
  companyBusinessNumber: string
  companyRepresentative: string | null
  companyAddress: string | null
  supplyAmount: number
  taxAmount: number
  totalAmount: number
  note: string | null
  lines: { lineId: string; lineNo: number; shipmentId: string; shipmentNumber: string; itemCode: string; itemName: string;
    unitCode: string | null; quantity: number; unitPrice: number; supplyAmount: number }[]
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
}

/** A shipment to the customer on no issued invoice yet. */
export interface InvoiceCandidateDto {
  shipmentId: string
  shipmentNumber: string
  orderNumber: string | null
  customerReference: string | null
  shippedOn: string
  lines: number
  supplyAmount: number
}

export interface InvoiceInput {
  partnerId: string
  shipmentIds: string[]
  issueDate: string
  taxType: TaxType
  note: string | null
  /** The same id for a repeat of this request, so a lost answer does not issue twice. */
  requestId: string
}

const profileKey = (projectId: string) => ['billing-profile', projectId]
const invoicesKey = (projectId: string) => ['sales-invoices', projectId]

export function useBillingProfileQuery(projectId: string) {
  return useQuery<BillingProfileDto | null>({
    queryKey: profileKey(projectId),
    enabled: Boolean(projectId),
    // No details yet is an answer, not an error: the server sends data null until they are first saved.
    queryFn: async () => {
      const envelope = await httpClient.get<ApiEnvelope<BillingProfileDto | null>>(`/billing-profiles/${encodeURIComponent(projectId)}`)
      return envelope.success && envelope.data === null ? null : unwrapApiResponse(envelope)
    },
  })
}

export function useSaveBillingProfile(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ input, expectedVersion }: { input: BillingProfileInput; expectedVersion: number | null }) =>
      unwrapApiResponse(await httpClient.put<ApiEnvelope<BillingProfileDto>>(`/billing-profiles/${encodeURIComponent(projectId)}`,
        { ...input, expectedVersion })),
    onSuccess: () => client.invalidateQueries({ queryKey: profileKey(projectId) }),
  })
}

export function useInvoicesQuery(projectId: string) {
  return useQuery<SalesInvoiceDto[]>({
    queryKey: invoicesKey(projectId),
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesInvoiceDto[]>>(
      `/sales-invoices?projectId=${encodeURIComponent(projectId)}`)),
  })
}

export function useInvoiceQuery(invoiceId: string) {
  return useQuery<SalesInvoiceDto>({
    queryKey: ['sales-invoice', invoiceId],
    enabled: Boolean(invoiceId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesInvoiceDto>>(
      `/sales-invoices/${encodeURIComponent(invoiceId)}`)),
  })
}

export function useInvoiceCandidatesQuery(projectId: string, partnerId: string) {
  return useQuery<InvoiceCandidateDto[]>({
    queryKey: ['invoice-candidates', projectId, partnerId],
    enabled: Boolean(projectId && partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<InvoiceCandidateDto[]>>(
      `/sales-invoices/candidates?projectId=${encodeURIComponent(projectId)}&partnerId=${encodeURIComponent(partnerId)}`)),
  })
}

export function useInvoiceMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: invoicesKey(projectId) }),
    client.invalidateQueries({ queryKey: ['invoice-candidates', projectId] }),
  ])
  return {
    issue: useMutation({
      mutationFn: async (input: InvoiceInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesInvoiceDto>>('/sales-invoices', { projectId, ...input })),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ invoiceId, reason }: { invoiceId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<SalesInvoiceDto>>(
          `/sales-invoices/${encodeURIComponent(invoiceId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}

/** The issued invoices of a period as CSV text, for tax invoices (ADR-056 decision 9). */
export async function fetchTaxExport(projectId: string, from: string, to: string): Promise<string> {
  return httpClient.get<string>(`/sales-invoices/tax-export?projectId=${encodeURIComponent(projectId)}&from=${from}&to=${to}`)
}
