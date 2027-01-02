import { useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  useCashBookQuery, useExpenseMutations, useExpensePlansQuery, useExpensesQuery, type CompanyExpenseDto, type ExpenseCategory, type ExpenseMethod,
  type ExpensePlanDto,
} from '../../../entities/billing/api/useExpenses'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { DateInput } from '../../../shared/ui/DateInput'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { won } from '../model/billingModel'
import {
  categoryText, emptyExpense, emptyPlan, EXPENSE_CATEGORIES, EXPENSE_METHODS, expenseFromPlan, expenseInput, movedText, planForm, planInput,
  type ExpenseForm, type PlanForm,
} from '../model/expenseModel'
import { methodText } from '../model/paymentModel'
import { inClosedMonth } from '../model/periodCloseModel'
import { ClosedCancelNote, ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { newRequestId } from './PaymentParts'
import './billing.css'

/**
 * Company expenses, what is expected every month, and the cash book (docs/architecture/adr/ADR-122-company-expenses.md). Only those who
 * write in the project see it.
 */
export function ExpensesRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const today = localToday(new Date())
  const [form, setForm] = useState<ExpenseForm>(() => emptyExpense(today))
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  const plans = useExpensePlansQuery(projectId)
  const backwards = Boolean(from && to && to < from)
  const refused = plans.isError

  return <div className="billing-route app-page">
    <Link to={`/projects/${encodeURIComponent(projectId)}/overview`} className="ui-back-link">{t('Overview')}</Link>
    <h1>{t('Expenses and cash book')}</h1>
    <p className="inspector-hint">{t('Money spent without an invoice, such as rent, salaries and card payments. The categories are only names; the accounts are kept in your accounting program.')}</p>
    {refused && <p role="alert">{errorMessage(plans.error)}</p>}
    {!refused && <>
      <ExpenseEntry projectId={projectId} today={today} form={form} onChange={setForm} />
      <Plans projectId={projectId} today={today} plans={plans.data ?? []} loaded={plans.isSuccess}
        onWrite={(plan, waiting) => setForm(expenseFromPlan(plan, waiting, today))} />
      <form className="ui-flex-row trade-status__choices" aria-label={t('Period')} onSubmit={(event) => event.preventDefault()}>
        <label>{t('First day')}<DateInput value={from} onChange={setFrom} /></label>
        <label>{t('Last day')}<DateInput value={to} onChange={setTo} /></label>
      </form>
      {backwards && <p role="alert">{t('The last day cannot be before the first.')}</p>}
      {from && to && !backwards && <>
        <Expenses projectId={projectId} from={from} to={to} />
        <CashBook projectId={projectId} from={from} to={to} />
      </>}
    </>}
  </div>
}

function CategorySelect({ label, value, onChange }: { label: string; value: ExpenseCategory; onChange: (value: ExpenseCategory) => void }) {
  return <label>{t('Category')}<select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as ExpenseCategory)}>
    {EXPENSE_CATEGORIES.map((one) => <option key={one} value={one}>{categoryText(one)}</option>)}</select></label>
}

function MethodSelect({ label, value, onChange }: { label: string; value: ExpenseMethod; onChange: (value: ExpenseMethod) => void }) {
  return <label>{t('Method')}<select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as ExpenseMethod)}>
    {EXPENSE_METHODS.map((one) => <option key={one} value={one}>{methodText(one)}</option>)}</select></label>
}

function ExpenseEntry({ projectId, today, form, onChange }: { projectId: string; today: string; form: ExpenseForm; onChange: (form: ExpenseForm) => void }) {
  const { record } = useExpenseMutations(projectId)
  const [problem, setProblem] = useState<string | null>(null)
  const [written, setWritten] = useState<string | null>(null)
  // The same typed expense sent again after a lost answer is the same request.
  const request = useRef({ of: '', id: '' })
  const closed = useClosedThrough()
  const change = (patch: Partial<ExpenseForm>) => { setWritten(null); onChange({ ...form, ...patch }) }

  function submit(event: FormEvent) {
    event.preventDefault()
    const { input, error } = expenseInput(form, today)
    setProblem(error)
    if (!input) return
    const of = JSON.stringify(input)
    if (request.current.of !== of) request.current = { of, id: newRequestId('expense') }
    record.mutate({ ...input, requestId: request.current.id }, { onSuccess: (made) => {
      request.current = { of: '', id: '' }
      setWritten(made.expenseNumber)
      onChange({ ...emptyExpense(today), spentOn: form.spentOn, category: form.category, method: form.method })
    } })
  }

  const shown = problem ?? (record.isError ? errorMessage(record.error) : null)
  return <form aria-label={t('New expense')} className="ui-stack--snug" onSubmit={submit}>
    <h2 className="ui-panel-title">{t('New expense')}</h2>
    {form.plan && <p role="status" className="ui-flush">{t('For {name}, {month}. Correct the amount to what was really paid.',
      { name: form.plan.planName, month: form.plan.month })}{' '}
      <button type="button" data-tone="link" onClick={() => change({ plan: null })}>{t('Not for this plan')}</button></p>}
    <div className="ui-flex-row trade-status__choices">
      <label>{t('Day')}<input type="date" max={today} value={form.spentOn} onChange={(event) => change({ spentOn: event.target.value })} /></label>
      <CategorySelect label={t('Expense category')} value={form.category} onChange={(category) => change({ category })} />
      <label>{t('Amount')}<input inputMode="numeric" data-width="money" value={form.amount} onChange={(event) => change({ amount: event.target.value })} /></label>
      <MethodSelect label={t('How it was paid')} value={form.method} onChange={(method) => change({ method })} />
      <label>{t('Payee')}<input maxLength={100} value={form.payee} onChange={(event) => change({ payee: event.target.value })} /></label>
      <label>{t('Note')}<input maxLength={500} value={form.note} onChange={(event) => change({ note: event.target.value })} /></label>
      <button type="submit" disabled={record.isPending}>{t('Write expense')}</button>
    </div>
    {form.method === 'card' && <p className="inspector-hint ui-flush">{t('Write each card payment on its day, and not the card bill again.')}</p>}
    <ClosedDateNote closedThrough={closed} date={form.spentOn} />
    {shown && <p role="alert">{shown}</p>}
    {written && <p role="status" className="ui-flush">{t('{number} is written.', { number: written })}</p>}
  </form>
}

function Plans({ projectId, today, plans, loaded, onWrite }: {
  projectId: string; today: string; plans: ExpensePlanDto[]; loaded: boolean
  onWrite: (plan: ExpensePlanDto, waiting: ExpensePlanDto['waiting'][number]) => void
}) {
  const { addPlan, changePlan } = useExpenseMutations(projectId)
  const [open, setOpen] = useState<{ plan: ExpensePlanDto | null; form: PlanForm } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const waiting = plans.flatMap((plan) => plan.waiting.map((one) => ({ plan, one }))).sort((a, b) => a.one.dueOn.localeCompare(b.one.dueOn))
  const failed = [addPlan, changePlan].find((one) => one.isError)
  const shown = problem ?? (failed ? errorMessage(failed.error) : null)

  function start(plan: ExpensePlanDto | null) {
    addPlan.reset()
    changePlan.reset()
    setProblem(null)
    setOpen({ plan, form: plan ? planForm(plan) : emptyPlan(today) })
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (!open) return
    const { input, error } = planInput(open.form)
    setProblem(error)
    if (!input) return
    const done = { onSuccess: () => setOpen(null) }
    if (open.plan) changePlan.mutate({ ...input, expensePlanId: open.plan.expensePlanId, expectedVersion: open.plan.version }, done)
    else addPlan.mutate(input, done)
  }

  return <section aria-label={t('Monthly expenses')} className="ui-stack--snug">
    <h2 className="ui-panel-title">{t('Monthly expenses')}</h2>
    <p className="inspector-hint ui-flush">{t('What goes out every month is in the cash forecast until the real one is written.')}</p>
    {waiting.length > 0 && <div className="ui-scroll-x"><table aria-label={t('Waiting to be written')} data-align="left">
      <thead><tr><th>{t('Waiting to be written')}</th><th>{t('Month')}</th><th>{t('Day')}</th><th className="num">{t('Amount')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{waiting.map(({ plan, one }) => <tr key={`${plan.expensePlanId}-${one.month}`}>
        <td>{plan.planName}</td><td>{one.month}</td><td className="ui-nowrap-text">{one.dueOn}{one.late && <span className="ui-warning"> {t('· late')}</span>}</td>
        <td className="num">{won(plan.amount)}</td>
        <td><button type="button" aria-label={t('Write {name} for {month}', { name: plan.planName, month: one.month })}
          onClick={() => onWrite(plan, one)}>{t('Write it')}</button></td>
      </tr>)}</tbody>
    </table></div>}
    {loaded && plans.length === 0 && <p className="inspector-hint ui-flush">{t('No monthly expenses yet.')}</p>}
    {plans.length > 0 && <div className="ui-scroll-x"><table aria-label={t('Monthly expenses')} data-align="left">
      <thead><tr><th>{t('Name')}</th><th>{t('Category')}</th><th>{t('Day')}</th><th className="num">{t('Amount')}</th><th>{t('Months')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{plans.map((plan) => <tr key={plan.expensePlanId} className={plan.lastMonth && plan.lastMonth < today.slice(0, 7) ? 'is-off' : undefined}>
        <td>{plan.planName}</td><td>{categoryText(plan.category)}</td><td>{plan.dayOfMonth}</td><td className="num">{won(plan.amount)}</td>
        <td className="ui-nowrap-text">{plan.firstMonth} ~ {plan.lastMonth ?? ''}</td>
        <td><button type="button" aria-label={t('Change {name}', { name: plan.planName })} onClick={() => start(plan)}>{t('Change')}</button></td>
      </tr>)}</tbody>
    </table></div>}
    {!open && <button type="button" data-align="start" onClick={() => start(null)}>{t('Add monthly expense')}</button>}
    {open && <form aria-label={open.plan ? open.plan.planName : t('New monthly expense')} className="ui-flex-row trade-status__choices" onSubmit={save}>
      <label>{t('Name')}<input maxLength={100} value={open.form.planName} onChange={(event) => setOpen({ ...open, form: { ...open.form, planName: event.target.value } })} /></label>
      <CategorySelect label={t('Monthly category')} value={open.form.category} onChange={(category) => setOpen({ ...open, form: { ...open.form, category } })} />
      <label>{t('Amount')}<input inputMode="numeric" data-width="money" value={open.form.amount}
        onChange={(event) => setOpen({ ...open, form: { ...open.form, amount: event.target.value } })} /></label>
      <label>{t('Day of the month')}<input inputMode="numeric" data-width="tiny" value={open.form.dayOfMonth} title={t('A shorter month pays on its last day.')}
        onChange={(event) => setOpen({ ...open, form: { ...open.form, dayOfMonth: event.target.value } })} /></label>
      <MethodSelect label={t('How it is paid')} value={open.form.method} onChange={(method) => setOpen({ ...open, form: { ...open.form, method } })} />
      <label>{t('Payee')}<input maxLength={100} value={open.form.payee} onChange={(event) => setOpen({ ...open, form: { ...open.form, payee: event.target.value } })} /></label>
      <label>{t('First month')}<input type="month" value={open.form.firstMonth}
        onChange={(event) => setOpen({ ...open, form: { ...open.form, firstMonth: event.target.value } })} /></label>
      <label>{t('Last month')}<input type="month" value={open.form.lastMonth} title={t('Empty while it goes on')}
        onChange={(event) => setOpen({ ...open, form: { ...open.form, lastMonth: event.target.value } })} /></label>
      <button type="submit" disabled={addPlan.isPending || changePlan.isPending}>{t('Save')}</button>
      <button type="button" onClick={() => setOpen(null)}>{t('Cancel')}</button>
    </form>}
    {shown && <p role="alert">{shown}</p>}
  </section>
}

function Expenses({ projectId, from, to }: { projectId: string; from: string; to: string }) {
  const query = useExpensesQuery(projectId, from, to, true)
  const { cancel } = useExpenseMutations(projectId)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const closed = useClosedThrough()
  const rows: CompanyExpenseDto[] = query.data ?? []
  return <section aria-label={t('Expenses')} className="ui-stack--snug">
    <h2 className="ui-panel-title">{t('Expenses')}</h2>
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && rows.length === 0 && <p className="inspector-hint ui-flush">{t('No expenses in this period.')}</p>}
    {rows.length > 0 && <div className="ui-scroll-x"><table aria-label={t('Expenses')} data-width="full" data-align="left">
      <thead><tr><th>{t('Number')}</th><th>{t('Day')}</th><th>{t('Category')}</th><th className="num">{t('Amount')}</th><th>{t('Method')}</th><th>{t('Payee')}</th>
        <th>{t('Note')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{rows.map((one) => <tr key={one.expenseId} className={one.status === 'cancelled' ? 'is-off' : undefined}>
        <td className="ui-nowrap-text">{one.expenseNumber}</td><td className="ui-nowrap-text">{one.spentOn}</td><td>{categoryText(one.category)}</td>
        <td className="num">{won(one.amount)}</td><td>{methodText(one.method)}</td><td>{one.payee ?? ''}</td>
        <td>{[one.planMonth && t('for {month}', { month: one.planMonth }), one.note].filter(Boolean).join(' · ')}</td>
        <td>{one.status === 'cancelled' ? <StatusMark tone="off">{t('Cancelled: {reason}', { reason: one.cancelReason ?? '' })}</StatusMark>
          : inClosedMonth(closed, one.spentOn) ? <ClosedCancelNote closedThrough={closed!} /> : <span className="ui-cluster">
            <input aria-label={t('Reason to cancel {number}', { number: one.expenseNumber })} value={reasons[one.expenseId] ?? ''} maxLength={500}
              data-width="reason" placeholder={t('Reason to cancel')} onChange={(event) => setReasons({ ...reasons, [one.expenseId]: event.target.value })} />
            <button type="button" disabled={cancel.isPending || !(reasons[one.expenseId] ?? '').trim()} aria-label={t('Cancel {number}', { number: one.expenseNumber })}
              onClick={() => cancel.mutate({ expenseId: one.expenseId, reason: (reasons[one.expenseId] ?? '').trim() })}>{t('Cancel')}</button>
          </span>}</td>
      </tr>)}</tbody>
    </table></div>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
  </section>
}

function CashBook({ projectId, from, to }: { projectId: string; from: string; to: string }) {
  const query = useCashBookQuery(projectId, from, to, true)
  const book = query.data
  return <section aria-label={t('Cash book')} className="ui-stack--snug">
    <h2 className="ui-panel-title">{t('Cash book')}</h2>
    <p className="inspector-hint ui-flush">{t('Every payment, refund and expense by the day the money moved. Cancelled ones and offsets are left out.')}</p>
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {book && book.entries.length === 0 && <p className="inspector-hint ui-flush">{t('No money moved in this period.')}</p>}
    {book && book.entries.length > 0 && <>
      <div className="ui-scroll-x" role="group" aria-label={t('Cash book by method')} tabIndex={0}><table aria-label={t('Cash book by method')} data-align="left">
        <thead><tr><th>{t('Method')}</th><th className="num">{t('Money in')}</th><th className="num">{t('Money out')}</th></tr></thead>
        <tbody>{book.methods.map((one) => <tr key={one.method}><td>{methodText(one.method)}</td>
          <td className="num">{won(one.moneyIn)}</td><td className="num">{won(one.moneyOut)}</td></tr>)}</tbody>
        <tfoot><tr><th>{t('Total')}</th><th className="num">{won(book.moneyIn)}</th><th className="num">{won(book.moneyOut)}</th></tr></tfoot>
      </table></div>
      <div className="ui-scroll-x" role="group" aria-label={t('Cash book')} tabIndex={0}><table aria-label={t('Cash book')} data-width="full" data-align="left">
        <thead><tr><th>{t('Day')}</th><th>{t('What')}</th><th>{t('Number')}</th><th>{t('Partner')}</th><th>{t('Method')}</th>
          <th className="num">{t('Money in')}</th><th className="num">{t('Money out')}</th></tr></thead>
        <tbody>{book.entries.map((one) => <tr key={`${one.kind}-${one.number}`}>
          <td className="ui-nowrap-text">{one.date}</td><td>{movedText(one)}</td><td className="ui-nowrap-text">{one.number}</td><td>{one.who ?? ''}</td>
          <td>{methodText(one.method)}</td><td className="num">{one.moneyIn ? won(one.moneyIn) : ''}</td>
          <td className="num">{one.moneyOut ? won(one.moneyOut) : ''}</td></tr>)}</tbody>
      </table></div>
    </>}
  </section>
}
