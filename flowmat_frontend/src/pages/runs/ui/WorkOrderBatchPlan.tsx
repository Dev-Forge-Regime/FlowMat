import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useProjectMembersQuery } from '../../../entities/project/api/useProjectMembersQuery'
import { useRescheduleWorkOrdersMutation } from '../../../entities/production/api/useWorkOrderReschedule'
import {
  useWorkOrderBatchPlanMutation, useWorkOrderPlanOrderMutation, type WorkOrderBatchPlanDto,
} from '../../../entities/production/api/useWorkOrderPlan'
import { useSaveWorkOrderMutation } from '../../../entities/production/api/useWorkOrders'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { WorkOrderDto } from '../../../shared/types/api'
import { t, nameOf } from '../../../shared/i18n/t'
import {
  batchApproved, batchDrafts, batchPlannable, defaultPlanFrom, orderSummary, planInput, planSchedule, planSummary, rescheduleInput,
} from '../model/workOrderPlanModel'

/**
 * Plans several work orders at once (docs/domain/equipment-schedule.md P8-P12): in the order they are ticked, each takes
 * the earliest dates on its equipment after the ones ticked before it. Drafts take the dates together; an approved order
 * keeps its dates until the project owner reschedules it. **Suggest order** puts the ticked orders in the order with the
 * fewest changeovers on each piece of equipment (P13-P16). The project owner can reschedule the approved ones to their
 * suggestions together, with one reason (P17).
 */
export function WorkOrderBatchPlan({ projectId, orders }: { projectId: string; orders: WorkOrderDto[] }) {
  const queryClient = useQueryClient()
  const candidates = batchPlannable(orders)
  const [picked, setPicked] = useState<string[]>([])
  const [from, setFrom] = useState(() => defaultPlanFrom({ plannedStartAt: null }, new Date()))
  const suggest = useWorkOrderBatchPlanMutation()
  const reorder = useWorkOrderPlanOrderMutation()
  const [orderNote, setOrderNote] = useState<string | null>(null)
  const save = useSaveWorkOrderMutation(projectId)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<number | null>(null)
  const [saveError, setSaveError] = useState<unknown>(null)
  const result = suggest.data
  const drafts = result ? batchDrafts(result.lines, orders) : []
  const done = saved !== null && saveError === null
  const me = useCurrentUserQuery().data?.userId
  const members = useProjectMembersQuery(projectId)
  const owner = members.data?.some((member) => member.userId === me && member.projectRole === 'owner'
    && member.memberStatus === 'active') ?? false
  const reschedule = useRescheduleWorkOrdersMutation(projectId)
  const [rescheduleReason, setRescheduleReason] = useState('')
  const [rescheduling, setRescheduling] = useState(false)
  // Kept with the answer it belongs to, so a new suggestion starts afresh; the orders done are skipped on a retry.
  const [rescheduleOutcome, setRescheduleOutcome] = useState<{
    answer: WorkOrderBatchPlanDto; done: string[]; error: unknown
  } | null>(null)
  const outcome = rescheduleOutcome && rescheduleOutcome.answer === result ? rescheduleOutcome : null
  const approved = result ? batchApproved(result.lines, orders) : []
  const toReschedule = approved.filter(({ order }) => !(outcome?.done ?? []).includes(order.workOrderId))

  function toggle(workOrderId: string, on: boolean) {
    setPicked((ids) => (on ? [...ids, workOrderId] : ids.filter((id) => id !== workOrderId)))
    suggest.reset()
    reorder.reset()
    setOrderNote(null)
    setSaved(null)
    setSaveError(null)
  }

  function suggestOrder() {
    const start = new Date(from)
    reorder.mutate(
      { projectId, workOrderIds: picked, from: Number.isNaN(start.getTime()) ? undefined : start.toISOString() },
      {
        onSuccess: (answer) => {
          setPicked(answer.workOrderIds)
          setOrderNote(orderSummary(answer))
          suggest.reset()
          setSaved(null)
          setSaveError(null)
        },
      },
    )
  }

  function ask() {
    const start = new Date(from)
    if (Number.isNaN(start.getTime()) || picked.length === 0) return
    setSaved(null)
    setSaveError(null)
    suggest.mutate({ projectId, workOrderIds: picked, from: start.toISOString() })
  }

  // One update per draft, in the batch's order; a refusal stops the rest and says how many were saved before it.
  async function applyDates() {
    setSaving(true)
    setSaveError(null)
    let count = 0
    try {
      for (const { order, plan } of drafts) {
        await save.mutateAsync({ workOrderId: order.workOrderId, ...planInput(order, plan) })
        count += 1
      }
    } catch (error) {
      setSaveError(error)
    } finally {
      setSaving(false)
      setSaved(count)
      void queryClient.invalidateQueries({ queryKey: ['work-order-readiness'] })
    }
  }

  // One reschedule per approved order, in the batch's order; a refusal stops the rest and says how many were changed.
  async function applyReschedules() {
    const reason = rescheduleReason.trim()
    if (!result || !reason) return
    setRescheduling(true)
    const done = [...(outcome?.done ?? [])]
    let failure: unknown = null
    try {
      for (const { order, plan } of toReschedule) {
        await reschedule.mutateAsync({ workOrderId: order.workOrderId, input: rescheduleInput(order, plan, reason) })
        done.push(order.workOrderId)
      }
    } catch (error) {
      failure = error
    } finally {
      setRescheduling(false)
      setRescheduleOutcome({ answer: result, done, error: failure })
      if (failure === null) setRescheduleReason('')
    }
  }

  if (candidates.length < 2) return null
  return (
    <section aria-label={t('Plan several orders')} className="ui-detail">
      <details>
        <summary>{t('Plan several orders')}</summary>
        <p className="inspector-hint">
          {t('Tick orders in the order they should run; each takes the earliest dates on its equipment after the ones ticked before it. Nothing changes until drafts take the dates.')}
        </p>
        {candidates.map((order) => {
          const place = picked.indexOf(order.workOrderId)
          return (
            <label key={order.workOrderId} className="ui-block ui-caption">
              <input
                type="checkbox"
                checked={place >= 0}
                onChange={(event) => toggle(order.workOrderId, event.target.checked)}
              />{' '}
              {place >= 0 ? `${place + 1}. ` : ''}{order.workOrderNumber} {order.workOrderTitle} · {nameOf('workOrderStatus', order.workOrderStatus.replace('_', ' '))}
            </label>
          )
        })}
        <div className="ui-wrap-row ui-caption ui-follow--snug">
          <label>
            {t('Plan from')}{' '}
            <input aria-label={t('Plan several from')} type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <button type="button" onClick={suggestOrder} disabled={picked.length < 2 || reorder.isPending}
            title={t('Fewest changeovers on each piece of equipment')}>
            {reorder.isPending ? t('Ordering...') : t('Suggest order')}
          </button>
          <button type="button" onClick={ask} disabled={picked.length === 0 || !from || suggest.isPending}>
            {suggest.isPending ? t('Suggesting...') : picked.length === 1 ? t('Suggest dates for {count} order', { count: picked.length }) : t('Suggest dates for {count} orders', { count: picked.length })}
          </button>
        </div>
        {orderNote && <p aria-label={t('Suggested order')} role="status" className="ui-caption">{orderNote}</p>}
        {reorder.isError && (
          <p role="alert" className="ui-danger ui-caption">{errorMessage(reorder.error, t('Failed to suggest an order.'))}</p>
        )}
        {suggest.isError && (
          <p role="alert" className="ui-danger ui-caption">{errorMessage(suggest.error, t('Failed to suggest dates.'))}</p>
        )}
        {result && (
          <ol aria-label={t('Suggested dates')} className="ui-caption ui-indented">
            {result.lines.map((line) => (
              <li key={line.workOrderId}>
                <strong>{line.workOrderNumber}</strong>{' '}
                {line.suggestion ? planSummary(line.suggestion) : <span className="ui-warning">{line.problem}</span>}
                {line.suggestion && line.workOrderStatus !== 'draft' && (
                  <span className="inspector-hint"> {t('· keeps its dates until the project owner reschedules it')}</span>
                )}
                {line.suggestion && planSchedule(line.suggestion).length > 0 && (
                  <div role="group" aria-label={t('Who works when for {workOrderNumber}', { workOrderNumber: line.workOrderNumber })} className="ui-nested">
                    {planSchedule(line.suggestion).map((text) => <div key={text}>{text}</div>)}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {drafts.length > 0 && !done && (
          <button type="button" onClick={() => void applyDates()} disabled={saving}>
            {saving ? t('Saving...') : drafts.length === 1 ? t('Use these dates for {count} draft', { count: drafts.length }) : t('Use these dates for {count} drafts', { count: drafts.length })}
          </button>
        )}
        {done && <p role="status" className="ui-caption">{saved === 1 ? t('Saved the dates of {count} draft.', { count: saved }) : t('Saved the dates of {count} drafts.', { count: saved ?? 0 })}</p>}
        {saveError !== null && (
          <p role="alert" className="ui-danger ui-caption">
            {errorMessage(saveError, t('Failed to save the dates.'))} {t('{count} saved before it.', { count: saved ?? 0 })}
          </p>
        )}
        {approved.length > 0 && !owner && (
          <p className="inspector-hint">{t('Only the project owner can reschedule the approved orders.')}</p>
        )}
        {owner && toReschedule.length > 0 && (
          <div role="group" aria-label={t('Reschedule approved orders')}
            className="ui-wrap-row ui-caption ui-follow">
            <label>
              {t('Reason *')}{' '}
              <input aria-label={t('Reschedule reason')} maxLength={1000} value={rescheduleReason} disabled={rescheduling}
                onChange={(event) => setRescheduleReason(event.target.value)} />
            </label>
            <button type="button" onClick={() => void applyReschedules()} disabled={rescheduling || !rescheduleReason.trim()}>
              {rescheduling ? t('Rescheduling...')
                : toReschedule.length === 1 ? t('Reschedule {count} approved order', { count: toReschedule.length }) : t('Reschedule {count} approved orders', { count: toReschedule.length })}
            </button>
          </div>
        )}
        {outcome && outcome.error === null && (
          <p role="status" aria-label={t('Rescheduled')} className="ui-caption">
            {outcome.done.length === 1 ? t('Rescheduled {count} approved order.', { count: outcome.done.length }) : t('Rescheduled {count} approved orders.', { count: outcome.done.length })}
          </p>
        )}
        {outcome && outcome.error !== null && (
          <p role="alert" className="ui-danger ui-caption">
            {errorMessage(outcome.error, t('Failed to reschedule.'))} {t('{count} rescheduled before it.', { count: outcome.done.length })}
          </p>
        )}
      </details>
    </section>
  )
}
