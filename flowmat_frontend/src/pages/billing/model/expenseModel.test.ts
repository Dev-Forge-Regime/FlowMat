import { describe, expect, it } from 'vitest'
import type { ExpensePlanDto } from '../../../entities/billing/api/useExpenses'
import { emptyExpense, emptyPlan, expenseFromPlan, expenseInput, planInput } from './expenseModel'

const plan: ExpensePlanDto = { expensePlanId: 'p1', planName: 'Rent', category: 'rent', amount: 1000000, dayOfMonth: 25, method: 'bank_transfer',
  payee: 'Landlord', firstMonth: '2041-01', lastMonth: null, version: 0, waiting: [] }

describe('expenseInput', () => {
  it('sends whole won and refuses fractions, nothing and days to come', () => {
    const form = { ...emptyExpense('2041-03-10'), amount: '12,500', payee: ' Cafe ' }
    expect(expenseInput(form, '2041-03-10').input).toEqual({ spentOn: '2041-03-10', category: 'other', amount: 12500, method: 'bank_transfer',
      payee: 'Cafe', note: null, expensePlanId: null, planMonth: null })
    expect(expenseInput({ ...form, amount: '0' }, '2041-03-10').error).toBe('Enter the amount in whole won, more than 0.')
    expect(expenseInput({ ...form, amount: '1.5' }, '2041-03-10').error).toBe('Enter the amount in whole won, more than 0.')
    expect(expenseInput({ ...form, spentOn: '2041-03-11' }, '2041-03-10').error).toBe('An expense is written once it is spent. Plan what is still to come.')
  })

  it('starts from a plan on its day, or today while that is still to come, and names the month', () => {
    expect(expenseFromPlan(plan, { month: '2041-02', dueOn: '2041-02-25' }, '2041-03-10')).toMatchObject({ spentOn: '2041-02-25', amount: '1000000',
      plan: { expensePlanId: 'p1', month: '2041-02' } })
    const early = expenseFromPlan(plan, { month: '2041-03', dueOn: '2041-03-25' }, '2041-03-10')
    expect(early.spentOn).toBe('2041-03-10')
    expect(expenseInput(early, '2041-03-10').input).toMatchObject({ expensePlanId: 'p1', planMonth: '2041-03' })
  })
})

describe('planInput', () => {
  it('needs a name, an amount, a day of the month and months in order', () => {
    const form = { ...emptyPlan('2041-03-10'), planName: 'Rent', amount: '1,000,000' }
    expect(planInput(form).input).toMatchObject({ amount: 1000000, dayOfMonth: 25, firstMonth: '2041-03', lastMonth: null })
    expect(planInput({ ...form, planName: ' ' }).error).toBe('Name the monthly expense.')
    expect(planInput({ ...form, dayOfMonth: '32' }).error).toBe('The day of the month is 1 to 31.')
    expect(planInput({ ...form, firstMonth: 'March' }).error).toBe('Give months like 2041-09.')
    expect(planInput({ ...form, lastMonth: '2041-02' }).error).toBe('The last month cannot be before the first.')
  })
})
