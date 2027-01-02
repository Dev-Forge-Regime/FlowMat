import type { CashBookDto, ExpenseCategory, ExpenseInput, ExpenseMethod, ExpensePlanDto, ExpensePlanInput } from '../../../entities/billing/api/useExpenses'
import { t } from '../../../shared/i18n/t'

export const EXPENSE_CATEGORIES: ExpenseCategory[] = ['payroll', 'insurance', 'rent', 'utilities', 'telecom', 'vehicle', 'supplies', 'meals', 'tax',
  'fees', 'interest', 'other']
export const EXPENSE_METHODS: ExpenseMethod[] = ['bank_transfer', 'cash', 'card', 'other']

export function categoryText(category: ExpenseCategory): string {
  switch (category) {
    case 'payroll': return t('Salaries')
    case 'insurance': return t('Social insurance')
    case 'rent': return t('Rent')
    case 'utilities': return t('Electricity, gas and water')
    case 'telecom': return t('Phone and internet')
    case 'vehicle': return t('Vehicles and freight')
    case 'supplies': return t('Supplies')
    case 'meals': return t('Meals and entertainment')
    case 'tax': return t('Taxes and dues')
    case 'fees': return t('Fees')
    case 'interest': return t('Loan interest')
    default: return t('Other')
  }
}

export interface ExpenseForm {
  spentOn: string
  category: ExpenseCategory
  amount: string
  method: ExpenseMethod
  payee: string
  note: string
  /** The plan and month it is the real one of. */
  plan: { expensePlanId: string; planName: string; month: string } | null
}

export function emptyExpense(today: string): ExpenseForm {
  return { spentOn: today, category: 'other', amount: '', method: 'bank_transfer', payee: '', note: '', plan: null }
}

/** What a plan says, to be corrected to what was really paid; paid on its day, or today when that is still to come. */
export function expenseFromPlan(plan: ExpensePlanDto, waiting: { month: string; dueOn: string }, today: string): ExpenseForm {
  return { spentOn: waiting.dueOn > today ? today : waiting.dueOn, category: plan.category, amount: String(plan.amount), method: plan.method,
    payee: plan.payee ?? '', note: '', plan: { expensePlanId: plan.expensePlanId, planName: plan.planName, month: waiting.month } }
}

/** Whole won, with or without thousands separators; null when it is not, or is 0. */
export function typedAmount(typed: string): number | null {
  const plain = typed.replace(/[,\s]/g, '')
  return /^\d{1,15}$/.test(plain) && Number(plain) > 0 ? Number(plain) : null
}

export function expenseInput(form: ExpenseForm, today: string): { input: ExpenseInput | null; error: string | null } {
  const amount = typedAmount(form.amount)
  if (amount === null) return { input: null, error: t('Enter the amount in whole won, more than 0.') }
  if (!form.spentOn) return { input: null, error: t('Give the day it was spent.') }
  if (form.spentOn > today) return { input: null, error: t('An expense is written once it is spent. Plan what is still to come.') }
  return { error: null, input: { spentOn: form.spentOn, category: form.category, amount, method: form.method, payee: form.payee.trim() || null,
    note: form.note.trim() || null, expensePlanId: form.plan?.expensePlanId ?? null, planMonth: form.plan?.month ?? null } }
}

export interface PlanForm {
  planName: string
  category: ExpenseCategory
  amount: string
  dayOfMonth: string
  method: ExpenseMethod
  payee: string
  firstMonth: string
  lastMonth: string
}

export function emptyPlan(today: string): PlanForm {
  return { planName: '', category: 'rent', amount: '', dayOfMonth: '25', method: 'bank_transfer', payee: '', firstMonth: today.slice(0, 7), lastMonth: '' }
}

export function planForm(plan: ExpensePlanDto): PlanForm {
  return { planName: plan.planName, category: plan.category, amount: String(plan.amount), dayOfMonth: String(plan.dayOfMonth), method: plan.method,
    payee: plan.payee ?? '', firstMonth: plan.firstMonth, lastMonth: plan.lastMonth ?? '' }
}

export function planInput(form: PlanForm): { input: ExpensePlanInput | null; error: string | null } {
  const amount = typedAmount(form.amount)
  const day = Number(form.dayOfMonth)
  if (!form.planName.trim()) return { input: null, error: t('Name the monthly expense.') }
  if (amount === null) return { input: null, error: t('Enter the amount in whole won, more than 0.') }
  if (!Number.isInteger(day) || day < 1 || day > 31) return { input: null, error: t('The day of the month is 1 to 31.') }
  // A browser without a month field lets anything be typed.
  if (!/^\d{4}-\d{2}$/.test(form.firstMonth) || (form.lastMonth && !/^\d{4}-\d{2}$/.test(form.lastMonth))) {
    return { input: null, error: t('Give months like 2041-09.') }
  }
  if (form.lastMonth && form.lastMonth < form.firstMonth) return { input: null, error: t('The last month cannot be before the first.') }
  return { error: null, input: { planName: form.planName.trim(), category: form.category, amount, dayOfMonth: day, method: form.method,
    payee: form.payee.trim() || null, firstMonth: form.firstMonth, lastMonth: form.lastMonth || null } }
}

export function movedText(entry: CashBookDto['entries'][number]): string {
  switch (entry.kind) {
    case 'payment': return t('Payment received')
    case 'refund': return t('Refund')
    case 'supplier_payment': return t('Payment to supplier')
    case 'supplier_refund': return t('Money back from supplier')
    default: return entry.category ? categoryText(entry.category) : t('Expense')
  }
}
