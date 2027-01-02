import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

export type ExpenseCategory = 'payroll' | 'insurance' | 'rent' | 'utilities' | 'telecom' | 'vehicle' | 'supplies' | 'meals' | 'tax' | 'fees'
  | 'interest' | 'other'
export type ExpenseMethod = 'bank_transfer' | 'cash' | 'card' | 'other'

/** Money spent without an invoice (docs/architecture/adr/ADR-122-company-expenses.md); `planMonth` is like 2041-09. */
export interface CompanyExpenseDto {
  expenseId: string
  expenseNumber: string
  status: 'recorded' | 'cancelled'
  spentOn: string
  category: ExpenseCategory
  amount: number
  method: ExpenseMethod
  payee: string | null
  note: string | null
  expensePlanId: string | null
  planMonth: string | null
  cancelReason: string | null
}

export interface ExpenseInput {
  spentOn: string
  category: ExpenseCategory
  amount: number
  method: ExpenseMethod
  payee: string | null
  note: string | null
  expensePlanId: string | null
  planMonth: string | null
}

export interface ExpensePlanInput {
  planName: string
  category: ExpenseCategory
  amount: number
  dayOfMonth: number
  method: ExpenseMethod
  payee: string | null
  firstMonth: string
  lastMonth: string | null
}

export interface ExpensePlanDto extends ExpensePlanInput {
  expensePlanId: string
  version: number
  /** Last month and this one, when no expense is written for them yet. */
  waiting: { month: string; dueOn: string; late: boolean }[]
}

/** How money moved: a payment or an expense, in any way but an offset. */
export type MovedMethod = ExpenseMethod | 'bill'

export interface CashBookDto {
  moneyIn: number
  moneyOut: number
  methods: { method: MovedMethod; moneyIn: number; moneyOut: number }[]
  entries: {
    date: string
    kind: 'payment' | 'refund' | 'supplier_payment' | 'supplier_refund' | 'expense'
    number: string
    who: string | null
    category: ExpenseCategory | null
    method: MovedMethod
    moneyIn: number
    moneyOut: number
  }[]
}

const period = (projectId: string, from: string, to: string) => new URLSearchParams({ projectId, from, to }).toString()

export function useExpensesQuery(projectId: string, from: string, to: string, enabled: boolean) {
  return useQuery<CompanyExpenseDto[]>({
    queryKey: ['company-expenses', projectId, 'list', from, to],
    enabled: Boolean(projectId) && enabled,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CompanyExpenseDto[]>>(
      `/company-expenses?${period(projectId, from, to)}`)),
  })
}

export function useExpensePlansQuery(projectId: string) {
  return useQuery<ExpensePlanDto[]>({
    queryKey: ['company-expenses', projectId, 'plans'],
    enabled: Boolean(projectId),
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ExpensePlanDto[]>>(
      `/expense-plans?projectId=${encodeURIComponent(projectId)}`)),
  })
}

/** Payments and refunds are in it too, so it is read again each time it is opened. */
export function useCashBookQuery(projectId: string, from: string, to: string, enabled: boolean) {
  return useQuery<CashBookDto>({
    queryKey: ['company-expenses', projectId, 'book', from, to],
    enabled: Boolean(projectId) && enabled,
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<CashBookDto>>(`/cash-book?${period(projectId, from, to)}`)),
  })
}

export function useExpenseMutations(projectId: string) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: ['company-expenses', projectId] })
  return {
    record: useMutation({
      mutationFn: async (input: ExpenseInput & { requestId: string }) => unwrapApiResponse(
        await httpClient.post<ApiEnvelope<CompanyExpenseDto>>('/company-expenses', { projectId, ...input })),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async ({ expenseId, reason }: { expenseId: string; reason: string }) => unwrapApiResponse(
        await httpClient.post<ApiEnvelope<CompanyExpenseDto>>(`/company-expenses/${encodeURIComponent(expenseId)}/cancel`, { reason })),
      onSuccess: refresh,
    }),
    addPlan: useMutation({
      mutationFn: async (input: ExpensePlanInput) => unwrapApiResponse(
        await httpClient.post<ApiEnvelope<ExpensePlanDto>>('/expense-plans', { projectId, ...input })),
      onSuccess: refresh,
    }),
    changePlan: useMutation({
      mutationFn: async ({ expensePlanId, ...input }: ExpensePlanInput & { expensePlanId: string; expectedVersion: number }) => unwrapApiResponse(
        await httpClient.put<ApiEnvelope<ExpensePlanDto>>(`/expense-plans/${encodeURIComponent(expensePlanId)}`, input)),
      onSuccess: refresh,
    }),
  }
}
