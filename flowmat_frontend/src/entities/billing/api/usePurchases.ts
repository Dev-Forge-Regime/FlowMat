import type { ReleaseInput } from './useBilling'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import type { AllocationInput, InvoicePartnerDto, InvoiceSupplyTotalsDto, TaxType } from './useBilling'

/** A supplier's invoice for receipts, as recorded (docs/architecture/adr/ADR-058-purchase-invoices.md). */
export interface PurchaseInvoiceDto {
  invoiceId: string
  projectId: string
  invoiceNumber: string
  status: 'recorded' | 'cancelled'
  taxType: TaxType
  issueDate: string
  dueDate: string
  partnerId: string
  partnerName: string
  partnerBusinessNumber: string | null
  supplierInvoiceNumber: string | null
  supplyAmount: number
  taxAmount: number
  totalAmount: number
  paidAmount: number
  balance: number
  note: string | null
  lines: { lineId: string; lineNo: number; receiptId: string; purchaseOrderId: string; orderNumber: string; itemCode: string;
    itemName: string; unitCode: string | null; quantity: number; unitPrice: number; supplyAmount: number }[]
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
  /** What recorded supplier credit notes took off it (ADR-107); absent from a server before it. */
  creditedAmount?: number
  /** What was owed before the company moved in (ADR-126): no lines; absent from a server before it. */
  opening?: boolean
}

/** A receipt from the supplier on no recorded purchase invoice; supplyAmount is null when its order line has no price. */
export interface PurchaseCandidateDto {
  receiptId: string
  purchaseOrderId: string
  orderNumber: string
  lineNo: number
  itemCode: string
  itemName: string
  unitCode: string | null
  quantity: number
  unitPrice: number | null
  supplyAmount: number | null
  lotNo: string | null
  receivedOn: string
  returnedOnLine: number
  /** How much of what went back on the line is to be replaced there. */
  replacementOnLine: number
  /** Why no invoice is waited for it (ADR-106); null when it is not closed. */
  closedReason: string | null
}

/** What was received from one supplier and is on no purchase invoice yet; it is in no payable balance (ADR-101). */
export interface UnbilledSupplierDto {
  /** Null when the order names no partner of the project. */
  partnerId: string | null
  partnerName: string | null
  receiptCount: number
  /** Before tax, of the receipts whose order line has a price. */
  supplyAmount: number
  unpricedCount: number
  oldestReceivedOn: string
  receipts: PurchaseCandidateDto[]
}

export interface PurchaseInvoiceInput {
  partnerId: string
  receiptIds: string[]
  issueDate: string
  taxType: TaxType
  supplierInvoiceNumber: string | null
  /** The total on the supplier's invoice; the server refuses it when the receipts work out otherwise. */
  supplierTotal: number | null
  note: string | null
  requestId: string
}

export type SupplierPaymentMethod = 'bank_transfer' | 'cash' | 'card' | 'bill' | 'offset' | 'other'

export interface SupplierPaymentDto {
  paymentId: string
  projectId: string
  paymentNumber: string
  status: 'recorded' | 'cancelled'
  partnerId: string
  partnerName: string
  paidOn: string
  amount: number
  allocated: number
  unapplied: number
  method: SupplierPaymentMethod
  reference: string | null
  note: string | null
  allocations: { allocationId: string; invoiceId: string; invoiceNumber: string | null; amount: number; live: boolean;
    createdAt: string }[]
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
  /** The return credits an offset used (ADR-068); absent from a server before it. */
  credits?: { returnId: string; orderNumber: string | null; creditNote: string | null; amount: number; live: boolean }[]
  /** What the supplier gave back of it (ADR-107); absent from a server before it. */
  refunded?: number
}

/** A supplier's return credit and what offsets can still use of it (docs/architecture/adr/ADR-068-return-credit-offset.md). */
export interface SupplierCreditDto {
  returnId: string
  purchaseOrderId: string
  orderNumber: string
  itemId: string | null
  lotNo: string | null
  returnedQuantity: number | null
  creditNote: string | null
  creditedAt: string
  creditAmount: number
  usedAmount: number
  leftAmount: number
}

export interface SupplierPaymentInput {
  partnerId: string
  paidOn: string
  amount: number
  method: SupplierPaymentMethod
  reference: string | null
  note: string | null
  allocations: AllocationInput[] | null
  requestId: string
  /** For an offset, the return credits it uses, adding up to the amount (ADR-068). */
  credits?: { returnId: string; amount: number }[]
  /** For an offset, that a credit used is another return than a supplier credit note on its order and item (ADR-107). */
  confirmSeparate?: boolean
}

/** What is owed to one supplier on a date, by days past due (ADR-058 decision 6). */
export interface PayableDto {
  partnerId: string
  partnerName: string
  invoiced: number
  paid: number
  balance: number
  unapplied: number
  notDue: number
  days1To30: number
  days31To60: number
  days61To90: number
  over90: number
  openInvoices: number
  oldestOpenDueDate: string | null
}

const invoicesKey = (projectId: string) => ['purchase-invoices', projectId]
const paymentsKey = (projectId: string) => ['supplier-payments', projectId]
const payablesKey = (projectId: string) => ['payables', projectId]

/** The supplier invoices that match, a page at a time. */
export function usePurchaseInvoicePagesQuery(projectId: string, filter: { status?: string; q?: string }) {
  return usePagedList<PurchaseInvoiceDto>(invoicesKey(projectId), '/purchase-invoices', projectId, filter)
}

/** Every invoice with something left to pay, for putting money on them; paid and cancelled ones are not sent. */
export function useOpenPurchaseInvoicesQuery(projectId: string) {
  return useQuery<PurchaseInvoiceDto[]>({
    queryKey: [...invoicesKey(projectId), 'open'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseInvoiceDto[]>>(
      `/purchase-invoices/open?projectId=${encodeURIComponent(projectId)}`)),
  })
}

/** Supply amounts from one day to another, both included, in all and by month; not asked while the period is backwards. */
export function usePurchaseInvoiceTotalsQuery(projectId: string, from: string, to: string, partnerId: string) {
  return useQuery<InvoiceSupplyTotalsDto>({
    queryKey: [...invoicesKey(projectId), 'supply-totals', from, to, partnerId],
    enabled: Boolean(projectId) && from <= to,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<InvoiceSupplyTotalsDto>>(
      `/purchase-invoices/supply-totals?${new URLSearchParams({ projectId, from, to, ...(partnerId ? { partnerId } : {}) }).toString()}`)),
  })
}

/** The suppliers with any invoice. */
export function usePurchaseInvoicePartnersQuery(projectId: string) {
  return useQuery<InvoicePartnerDto[]>({
    queryKey: [...invoicesKey(projectId), 'partners'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<InvoicePartnerDto[]>>(
      `/purchase-invoices/partners?projectId=${encodeURIComponent(projectId)}`)),
  })
}

export function usePurchaseCandidatesQuery(projectId: string, partnerId: string) {
  return useQuery<PurchaseCandidateDto[]>({
    queryKey: ['purchase-candidates', projectId, partnerId],
    enabled: Boolean(projectId && partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PurchaseCandidateDto[]>>(
      `/purchase-invoices/candidates?projectId=${encodeURIComponent(projectId)}&partnerId=${encodeURIComponent(partnerId)}`)),
  })
}

const asOfParam = (asOf: string) => asOf ? `&asOf=${encodeURIComponent(asOf)}` : ''

/** `asOf` empty is now; a day answers the list as it stood at the end of it (ADR-101). */
export function useUnbilledReceiptsQuery(projectId: string, enabled = true, asOf = '') {
  return useQuery<UnbilledSupplierDto[]>({
    queryKey: asOf ? ['purchase-unbilled', projectId, 'as-of', asOf] : ['purchase-unbilled', projectId],
    enabled: Boolean(projectId) && enabled,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<UnbilledSupplierDto[]>>(
      `/purchase-invoices/unbilled?projectId=${encodeURIComponent(projectId)}${asOfParam(asOf)}`)),
  })
}

/** Every receipt of that list as CSV text. */
export async function fetchUnbilledExport(projectId: string, asOf: string): Promise<string> {
  return httpClient.get<string>(`/purchase-invoices/unbilled/export?projectId=${encodeURIComponent(projectId)}${asOfParam(asOf)}`)
}

/** A receipt a person said no invoice will come for (ADR-106). */
export interface ClosedReceiptDto {
  receipt: PurchaseCandidateDto
  supplierName: string | null
  reason: string
  closedBy: string
  closedAt: string
}

export function useClosedReceiptsQuery(projectId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['purchase-unbilled', projectId, 'closed'],
    enabled: Boolean(projectId) && enabled,
    initialPageParam: '',
    queryFn: async ({ pageParam }) => unwrapApiResponse(await httpClient.get<ApiEnvelope<{ rows: ClosedReceiptDto[]; nextCursor: string | null }>>(
      `/purchase-invoices/unbilled/closed?projectId=${encodeURIComponent(projectId)}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`)),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}

export function useReceiptClosing(projectId: string) {
  const client = useQueryClient()
  const send = (action: 'close' | 'reopen') => async ({ receiptId, ...body }: { receiptId: string; reason?: string; requestId: string }) =>
    unwrapApiResponse(await httpClient.post<ApiEnvelope<{ closed: boolean }>>(
      `/purchase-invoices/unbilled/${encodeURIComponent(receiptId)}/${action}`, { projectId, ...body }))
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['purchase-unbilled', projectId] }),
    client.invalidateQueries({ queryKey: ['purchase-candidates', projectId] }),
  ])
  return {
    close: useMutation({ mutationFn: send('close'), onSuccess: refresh }),
    reopen: useMutation({ mutationFn: send('reopen'), onSuccess: refresh }),
    closeMany: useMutation({
      mutationFn: async (body: { receiptIds: string[]; reason: string; requestId: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<{ closed: boolean }[]>>('/purchase-invoices/unbilled/close', { projectId, ...body })),
      // Refused too: what stood in the way has changed, and the list should show it.
      onSettled: refresh,
    }),
  }
}

/** The payments a page at a time, newest first; `open` keeps those with money left on no invoice (ADR-103). */
export function useSupplierPaymentPages(projectId: string, filter: { q: string; open: boolean }) {
  return usePagedList<SupplierPaymentDto>(paymentsKey(projectId), '/supplier-payments', projectId, {
    ...(filter.open && { open: 'true' }), ...(filter.q && { q: filter.q }),
  })
}

export function usePayablesQuery(projectId: string, asOf: string) {
  return useQuery<PayableDto[]>({
    queryKey: [...payablesKey(projectId), asOf],
    enabled: Boolean(projectId && asOf),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<PayableDto[]>>(
      `/payables?projectId=${encodeURIComponent(projectId)}&asOf=${encodeURIComponent(asOf)}`)),
  })
}

export function useSupplierCreditsQuery(projectId: string, partnerId: string) {
  return useQuery<SupplierCreditDto[]>({
    queryKey: ['supplier-credits', projectId, partnerId],
    enabled: Boolean(projectId && partnerId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SupplierCreditDto[]>>(
      `/supplier-credits?projectId=${encodeURIComponent(projectId)}&partnerId=${encodeURIComponent(partnerId)}`)),
  })
}

export function usePurchaseMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: invoicesKey(projectId) }),
    client.invalidateQueries({ queryKey: ['purchase-candidates', projectId] }),
    client.invalidateQueries({ queryKey: ['purchase-unbilled', projectId] }),
    client.invalidateQueries({ queryKey: paymentsKey(projectId) }),
    client.invalidateQueries({ queryKey: payablesKey(projectId) }),
    client.invalidateQueries({ queryKey: ['supplier-credits', projectId] }),
  ])
  const post = async <T>(path: string, body: unknown) => unwrapApiResponse(await httpClient.post<ApiEnvelope<T>>(path, body))
  return {
    record: useMutation({
      mutationFn: (input: PurchaseInvoiceInput) => post<PurchaseInvoiceDto>('/purchase-invoices', { projectId, ...input }),
      onSuccess: refresh,
    }),
    cancelInvoice: useMutation({
      mutationFn: ({ invoiceId, reason }: { invoiceId: string; reason: string }) =>
        post<PurchaseInvoiceDto>(`/purchase-invoices/${encodeURIComponent(invoiceId)}/cancel`, { reason }),
      onSuccess: refresh,
    }),
    pay: useMutation({
      mutationFn: (input: SupplierPaymentInput) => post<SupplierPaymentDto>('/supplier-payments', { projectId, ...input }),
      onSuccess: refresh,
    }),
    apply: useMutation({
      mutationFn: ({ paymentId, requestId }: { paymentId: string; requestId: string }) =>
        post<SupplierPaymentDto>(`/supplier-payments/${encodeURIComponent(paymentId)}/allocations`, { requestId, allocations: null }),
      onSuccess: refresh,
    }),
    release: useMutation({
      mutationFn: ({ paymentId, ...body }: ReleaseInput) =>
        post<SupplierPaymentDto>(`/supplier-payments/${encodeURIComponent(paymentId)}/releases`, body),
      onSuccess: refresh,
    }),
    cancelPayment: useMutation({
      mutationFn: ({ paymentId, reason }: { paymentId: string; reason: string }) =>
        post<SupplierPaymentDto>(`/supplier-payments/${encodeURIComponent(paymentId)}/cancel`, { reason }),
      onSuccess: refresh,
    }),
  }
}
