import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState, type FormEvent } from 'react'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useProjectMembersQuery } from '../../../entities/project/api/useProjectMembersQuery'
import { useRescheduleWorkOrderMutation, useWorkOrderReschedulesQuery,
  type WorkOrderRescheduleInput } from '../../../entities/production/api/useWorkOrderReschedule'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { WorkOrderDto } from '../../../shared/types/api'
import { localDateInput, rescheduleDates } from '../model/workOrderReschedule'
import { t } from '../../../shared/i18n/t'

const showDate = (iso: string | null) => iso ? new Date(iso).toLocaleString(dateLocale()) : t('Not planned')

export function WorkOrderReschedule({ order, projectId }: { order: WorkOrderDto; projectId: string }) {
  const me = useCurrentUserQuery().data?.userId
  const members = useProjectMembersQuery(projectId)
  const owner = members.data?.some((member) => member.userId === me && member.projectRole === 'owner' && member.memberStatus === 'active') ?? false
  const history = useWorkOrderReschedulesQuery(order.workOrderId)
  const mutation = useRescheduleWorkOrderMutation(projectId, order.workOrderId)
  const [base, setBase] = useState(order)
  const [start, setStart] = useState(localDateInput(order.plannedStartAt))
  const [end, setEnd] = useState(localDateInput(order.plannedEndAt))
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [unconfirmed, setUnconfirmed] = useState<WorkOrderRescheduleInput | null>(null)
  const editable = owner && (order.workOrderStatus === 'approved' || order.workOrderStatus === 'in_progress')
  const startFixed = order.workOrderStatus === 'in_progress' || Boolean(order.actualStartAt)
  const locked = mutation.isPending || Boolean(unconfirmed)

  function loadPlan(current: WorkOrderDto) {
    setBase(current); setStart(localDateInput(current.plannedStartAt)); setEnd(localDateInput(current.plannedEndAt))
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    let input: WorkOrderRescheduleInput
    try {
      input = unconfirmed ?? { ...rescheduleDates(base, start, end), reason: reason.trim() }
      if (!input.reason) throw new Error(t('A reason is required.'))
    } catch (error) { setMessage(errorMessage(error)); return }
    setMessage(null)
    try {
      const result = await mutation.mutateAsync(input)
      setUnconfirmed(null); loadPlan(result.workOrder); setReason(''); setMessage(t('Schedule changed.'))
    } catch (error) {
      const status = typeof error === 'object' && error !== null && 'httpStatus' in error ? Number(error.httpStatus) : 0
      if (!status || status >= 500) setUnconfirmed(input)
      else setUnconfirmed(null)
      setMessage(errorMessage(error, t('Failed to change schedule.')))
    }
  }
  return (
    <section aria-label={t('Schedule {workOrderNumber}', { workOrderNumber: order.workOrderNumber })} className="ui-caption ui-inset">
      <h4 className="ui-mt0">{t('Schedule and changes')}</h4>
      {editable ? (
        <form onSubmit={(event) => void submit(event)} className="ui-form ui-form--wide">
          <label>{t('New planned start')} <input type="datetime-local" step="1" value={start} disabled={locked || startFixed}
            onChange={(event) => setStart(event.target.value)} /></label>
          {startFixed && <span>{t('Execution has started; the planned start is fixed.')}</span>}
          <label>{t('New planned end')} <input type="datetime-local" step="1" value={end} disabled={locked}
            onChange={(event) => setEnd(event.target.value)} /></label>
          <label>{t('Reason *')} <textarea value={reason} required maxLength={1000} disabled={locked}
            onChange={(event) => setReason(event.target.value)} /></label>
          <div className="ui-flex-row">
            <button type="submit" disabled={mutation.isPending}>{mutation.isPending ? t('Saving...') : unconfirmed ? t('Retry schedule change') : t('Change schedule')}</button>
            <button type="button" disabled={locked} onClick={() => { loadPlan(order); setMessage(null); mutation.reset() }}>{t('Reload current plan')}</button>
          </div>
        </form>
      ) : <p>{t('Only the project owner can change an approved or running order\'s schedule.')}</p>}
      {members.isError && <p role="alert">{errorMessage(members.error, t('Failed to check your project role.'))}</p>}
      {message && <p role={mutation.isError ? 'alert' : 'status'}>{message}</p>}
      {unconfirmed && <p role="alert">{t('The result is unconfirmed. Retry the same schedule change before editing the plan.')}</p>}
      {history.isLoading && <p>{t('Loading schedule history...')}</p>}
      {history.isError && <p role="alert">{errorMessage(history.error, t('Failed to load schedule history.'))}</p>}
      {history.data?.length === 0 && <p>{t('No schedule changes recorded.')}</p>}
      <ol className="ui-indented">
        {history.data?.map((change) => <li key={change.changeId} className="ui-follow">
          <div>{showDate(change.changedAt)} · {change.changedBy}: {change.reason}</div>
          <div>{showDate(change.previousPlannedStartAt)} → {showDate(change.previousPlannedEndAt)}</div>
          <div>{t('Changed to: {start} → {end}', { start: showDate(change.plannedStartAt), end: showDate(change.plannedEndAt) })}</div>
        </li>)}
      </ol>
    </section>
  )
}
