import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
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
  /** What live payments put on it (ADR-057 decision 4). */
  paidAmount: number
  /** What issued credit notes took off it (ADR-070); absent from a server before it. */
  creditedAmount?: number
  /** What is left to pay; 0 once cancelled. */
  balance: number
  note: string | null
  lines: { lineId: string; lineNo: number; shipmentId: string; shipmentNumber: string; itemCode: string; itemName: string;
    unitCode: string | null; quantity: number; unitPrice: number; supplyAmount: number;
    /** What the customer called the item when it was shipped (ADR-119). */
    customerItemCode?: string | null; customerItemName?: string | null }[]
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
  /** What was owed before the company moved in (ADR-126): no lines; absent from a server before it. */
  opening?: boolean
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

export type PaymentMethod = 'bank_transfer' | 'cash' | 'card' | 'bill' | 'other'

/** Money received from one customer and the invoices it is on (docs/architecture/adr/ADR-057-customer-payments.md). */
export interface CustomerPaymentDto {
  paymentId: string
  projectId: string
  paymentNumber: string
  status: 'recorded' | 'cancelled'
  partnerId: string
  partnerName: string
  receivedOn: string
  amount: number
  /** What its live allocations put on invoices. */
  allocated: number
  /** What is on no invoice yet; 0 once cancelled. */
  unapplied: number
  /** What live refunds gave back (ADR-076), already taken off unapplied. */
  refunded: number
  method: PaymentMethod
  reference: string | null
  note: string | null
  allocations: { allocationId: string; invoiceId: string; invoiceNumber: string | null; amount: number; live: boolean;
    createdAt: string }[]
  createdBy: string
  createdAt: string
  cancelledBy: string | null
  cancelledAt: string | null
  cancelReason: string | null
}

/** Money of a payment to take back off one invoice (docs/architecture/adr/ADR-092-payment-release.md). */
export interface ReleaseInput {
  paymentId: string
  invoiceId: string
  amount: number
  /** The same id repeats the same release; another amount needs another id. */
  requestId: string
}

/** One customer's shipments of a month that wait for an invoice (docs/architecture/adr/ADR-125-month-end-batch.md). */
export interface MonthCustomerDto {
  partnerId: string
  partnerName: string
  /** That of its newest invoice; taxable when it has none. */
  taxType: TaxType
  supplyAmount: number
  shipments: InvoiceCandidateDto[]
  /** Why no invoice can be issued for it here; null when one can. */
  blocked: 'not_customer' | 'too_many_shipments' | 'nothing_to_charge' | null
}

export interface MonthInvoicesDto {
  month: string
  lastDay: string
  companyKnown: boolean
  customers: MonthCustomerDto[]
  earlierShipments: number
  earliestMonth: string | null
}

export interface MonthInvoicesInput {
  issueDate: string
  customers: { partnerId: string; taxType: TaxType; shipmentIds: string[] }[]
  requestId: string
}

export interface MonthInvoiceResultDto {
  issued: number
  skipped: number
  rows: { partnerId: string; outcome: 'issued' | 'skipped'; invoiceId: string | null; invoiceNumber: string | null
    totalAmount: number | null; reason: 'already_invoiced' | 'shipment_cancelled' | 'cancelled_since' | 'refused' | null
    message: string | null }[]
}

export interface AllocationInput {
  invoiceId: string
  amount: number
}

export interface PaymentInput {
  partnerId: string
  receivedOn: string
  amount: number
  method: PaymentMethod
  reference: string | null
  note: string | null
  /** null fills the invoices that fall due first; an empty list puts the money on none. */
  allocations: AllocationInput[] | null
  requestId: string
}

/** What one customer owes on a date, by days past due; the five ages add up to the balance (ADR-057 decision 5). */
export interface ReceivableDto {
  partnerId: string
  partnerName: string
  invoiced: number
  received: number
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

const profileKey = (projectId: string) => ['billing-profile', projectId]
/** Supply amounts of a period, cancelled invoices left out; the months that have any, as yyyy-mm. */
export interface InvoiceSupplyTotalsDto {
  supplyAmount: number
  months: { month: string; supplyAmount: number }[]
}

export interface InvoicePartnerDto {
  partnerId: string
  partnerName: string
}

const invoicesKey = (projectId: string) => ['sales-invoices', projectId]
const paymentsKey = (projectId: string) => ['customer-payments', projectId]
const receivablesKey = (projectId: string) => ['receivables', projectId]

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
    // At once, so that saving again goes from the version just saved.
    onSuccess: (saved) => client.setQueryData(profileKey(projectId), saved),
  })
}

/** The invoices that match, a page at a time. */
export function useInvoicePagesQuery(projectId: string, filter: { status?: string; q?: string }) {
  return usePagedList<SalesInvoiceDto>(invoicesKey(projectId), '/sales-invoices', projectId, filter)
}

/** One of the invoices listed, whichever page it is on; the row already loaded shows until it is in. */
export function useListedInvoiceQuery(projectId: string, invoiceId: string | null, row?: SalesInvoiceDto) {
  return useQuery<SalesInvoiceDto>({
    queryKey: [...invoicesKey(projectId), 'one', invoiceId],
    enabled: Boolean(projectId) && invoiceId !== null,
    placeholderData: row,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesInvoiceDto>>(`/sales-invoices/${encodeURIComponent(invoiceId ?? '')}`)),
  })
}

/** Every invoice with something left to pay, for putting money on them; paid and cancelled ones are not sent. */
export function useOpenInvoicesQuery(projectId: string) {
  return useQuery<SalesInvoiceDto[]>({
    queryKey: [...invoicesKey(projectId), 'open'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<SalesInvoiceDto[]>>(
      `/sales-invoices/open?projectId=${encodeURIComponent(projectId)}`)),
  })
}

/** Supply amounts from one day to another, both included, in all and by month; not asked while the period is backwards. */
export function useInvoiceTotalsQuery(projectId: string, from: string, to: string, partnerId: string) {
  return useQuery<InvoiceSupplyTotalsDto>({
    queryKey: [...invoicesKey(projectId), 'supply-totals', from, to, partnerId],
    enabled: Boolean(projectId) && from <= to,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<InvoiceSupplyTotalsDto>>(
      `/sales-invoices/supply-totals?${new URLSearchParams({ projectId, from, to, ...(partnerId ? { partnerId } : {}) }).toString()}`)),
  })
}

/** The customers with any invoice. */
export function useInvoicePartnersQuery(projectId: string) {
  return useQuery<InvoicePartnerDto[]>({
    queryKey: [...invoicesKey(projectId), 'partners'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<InvoicePartnerDto[]>>(
      `/sales-invoices/partners?projectId=${encodeURIComponent(projectId)}`)),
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
    client.invalidateQueries({ queryKey: receivablesKey(projectId) }),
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

/** What waits for an invoice at the end of a month like 2041-09. */
export function useMonthInvoicesQuery(projectId: string, month: string) {
  return useQuery<MonthInvoicesDto>({
    queryKey: [...invoicesKey(projectId), 'month-end', month],
    enabled: Boolean(projectId) && /^\d{4}-\d{2}$/.test(month),
    // What is billed is what is seen: always read anew.
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<MonthInvoicesDto>>(
      `/sales-invoices/month-end?${new URLSearchParams({ projectId, month })}`)),
  })
}

/** Issues one invoice for each customer; read again after a lost answer too, as some may have been issued. */
export function useIssueMonthInvoices(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: MonthInvoicesInput) =>
      unwrapApiResponse(await httpClient.post<ApiEnvelope<MonthInvoiceResultDto>>('/sales-invoices/month-end', { projectId, ...input })),
    onSettled: () => Promise.all([
      client.invalidateQueries({ queryKey: invoicesKey(projectId) }),
      client.invalidateQueries({ queryKey: receivablesKey(projectId) }),
    ]),
  })
}

/** The issued invoices of a period as CSV text, for tax invoices (ADR-056 decision 9). */
export async function fetchTaxExport(projectId: string, from: string, to: string): Promise<string> {
  return httpClient.get<string>(`/sales-invoices/tax-export?projectId=${encodeURIComponent(projectId)}&from=${from}&to=${to}`)
}

/** The payments a page at a time, newest first; `open` keeps those with money left on no invoice (ADR-103). */
export function useCustomerPaymentPages(projectId: string, filter: { q: string; open: boolean }) {
  return usePagedList<CustomerPaymentDto>(paymentsKey(projectId), '/customer-payments', projectId, {
    ...(filter.open && { open: 'true' }), ...(filter.q && { q: filter.q }),
  })
}

/** Every payment with money neither on an invoice nor refunded. */
export function useOpenCustomerPaymentsQuery(projectId: string) {
  return useQuery<CustomerPaymentDto[]>({
    queryKey: [...paymentsKey(projectId), 'open'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CustomerPaymentDto[]>>(
      `/customer-payments/open?projectId=${encodeURIComponent(projectId)}`)),
  })
}

/** What each customer owes on asOf (YYYY-MM-DD). */
export function useReceivablesQuery(projectId: string, asOf: string) {
  return useQuery<ReceivableDto[]>({
    queryKey: [...receivablesKey(projectId), asOf],
    enabled: Boolean(projectId && asOf),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ReceivableDto[]>>(
      `/receivables?projectId=${encodeURIComponent(projectId)}&asOf=${encodeURIComponent(asOf)}`)),
  })
}

export function usePaymentMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: paymentsKey(projectId) }),
    client.invalidateQueries({ queryKey: receivablesKey(projectId) }),
    client.invalidateQueries({ queryKey: invoicesKey(projectId) }),
  ])
  return {
    record: useMutation({
      mutationFn: async (input: PaymentInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<CustomerPaymentDto>>('/customer-payments', { projectId, ...input })),
      onSuccess: refresh,
    }),
    apply: useMutation({
      mutationFn: async ({ paymentId, requestId }: { paymentId: string; requestId: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<CustomerPaymentDto>>(
          `/customer-payments/${encodeURIComponent(paymentId)}/allocations`, { requestId, allocations: null })),
      onSuccess: refresh,
    }),
    release: useMutation({
      mutationFn: async ({ paymentId, ...body }: ReleaseInput) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<CustomerPaymentDto>>(
          `/customer-payments/${encodeURIComponent(paymentId)}/releases`, body)),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ paymentId, reason }: { paymentId: string; reason: string }) =>
        unwrapApiResponse(await httpClient.post<ApiEnvelope<CustomerPaymentDto>>(
          `/customer-payments/${encodeURIComponent(paymentId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
  }
}

/** The account codes of the journal export (docs/architecture/adr/ADR-061-accounting-export.md); version 0 is the defaults. */
export interface AccountingProfileDto {
  projectId: string
  receivableAccount: string
  revenueAccount: string
  outputVatAccount: string
  purchaseAccount: string
  inputVatAccount: string
  payableAccount: string
  bankAccount: string
  cashAccount: string
  notesReceivableAccount: string
  notesPayableAccount: string
  /** 대손상각비(ADR-075); 그 전 서버에는 없다. */
  badDebtAccount?: string
  version: number
}

export type AccountCodes = Omit<AccountingProfileDto, 'projectId' | 'version'>

const accountingKey = (projectId: string) => ['accounting-profile', projectId]

export function useAccountingProfileQuery(projectId: string) {
  return useQuery<AccountingProfileDto>({
    queryKey: accountingKey(projectId),
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<AccountingProfileDto>>(
      `/accounting-profiles/${encodeURIComponent(projectId)}`)),
  })
}

export function useSaveAccountingProfile(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ codes, expectedVersion }: { codes: AccountCodes; expectedVersion: number }) =>
      unwrapApiResponse(await httpClient.put<ApiEnvelope<AccountingProfileDto>>(`/accounting-profiles/${encodeURIComponent(projectId)}`,
        { ...codes, expectedVersion })),
    onSuccess: (saved) => client.setQueryData(accountingKey(projectId), saved),
  })
}

/** The period's journal lines as CSV text (ADR-061 decision 1). */
export async function fetchAccountingExport(projectId: string, from: string, to: string): Promise<string> {
  return httpClient.get<string>(`/accounting-export?projectId=${encodeURIComponent(projectId)}&from=${from}&to=${to}`)
}
