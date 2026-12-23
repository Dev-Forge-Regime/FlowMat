import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { EquipmentLoadOrderDto } from '../../../entities/production/api/useEquipmentLoad'
import { useRescheduleWorkOrderMutation } from '../../../entities/production/api/useWorkOrderReschedule'
import { useSaveWorkOrderMutation } from '../../../entities/production/api/useWorkOrders'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { WorkOrderDto } from '../../../shared/types/api'
import { planInput, rescheduleInput } from '../../runs/model/workOrderPlanModel'
import { localDateTimeInput, movedWindow } from '../model/equipmentLoadModel'
import { t } from '../../../shared/i18n/t'

/**
 * Moves an order to a new start from the load board, keeping its length (docs/domain/equipment-load.md M1-M4). A draft is
 * saved as it is with the new dates; an approved or running order is rescheduled by the project owner with a reason.
 */
export function LoadOrderMove({ projectId, order, full, role }: {
  projectId: string; order: EquipmentLoadOrderDto; full: WorkOrderDto | undefined; role: string | null
}) {
  const draft = order.workOrderStatus === 'draft'
  const allowed = draft ? role === 'owner' || role === 'editor'
    : (order.workOrderStatus === 'approved' || order.workOrderStatus === 'in_progress') && role === 'owner'
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState('')
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const client = useQueryClient()
  const save = useSaveWorkOrderMutation(projectId)
  const reschedule = useRescheduleWorkOrderMutation(projectId, order.workOrderId)
  if (!allowed) return null
  const pending = save.isPending || reschedule.isPending
  const failure = save.error ?? reschedule.error

  function close() {
    setOpen(false)
    setProblem(null)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const moved = movedWindow(order, start)
    if (!moved) {
      setProblem('Pick a new start that differs from the planned one.')
      return
    }
    if (!draft && !reason.trim()) {
      setProblem('Give a reason for moving an approved order.')
      return
    }
    setProblem(null)
    const done = () => {
      void client.invalidateQueries({ queryKey: ['equipment-load', projectId] })
      close()
    }
    if (draft) {
      if (!full) return
      save.mutate({ workOrderId: order.workOrderId, ...planInput(full, moved) }, { onSuccess: done })
    } else {
      reschedule.mutate(rescheduleInput(order, moved, reason.trim()), { onSuccess: done })
    }
  }

  if (!open) {
    return <button type="button" aria-label={t('Move {workOrderNumber}', { workOrderNumber: order.workOrderNumber })} disabled={draft && !full}
      onClick={() => { setStart(localDateTimeInput(order.plannedStartAt)); setReason(''); setOpen(true) }}>{t('Move')}</button>
  }
  return (
    <form aria-label={t('Move {workOrderNumber}', { workOrderNumber: order.workOrderNumber })} onSubmit={submit} className="ui-entry-row ui-entry-row--fields">
      <label className="ui-field ui-field--snug">{t('New start')}
        <input type="datetime-local" aria-label={t('New start of {workOrderNumber}', { workOrderNumber: order.workOrderNumber })} value={start}
          onChange={(event) => setStart(event.target.value)} />
      </label>
      {!draft && (
        <label className="ui-field ui-field--snug">{t('Reason')}
          <input aria-label={t('Reason for moving {workOrderNumber}', { workOrderNumber: order.workOrderNumber })} maxLength={1000} value={reason}
            onChange={(event) => setReason(event.target.value)} />
        </label>
      )}
      <button type="submit" disabled={pending}>{pending ? t('Saving...') : t('Save move')}</button>
      <button type="button" onClick={close}>{t('Cancel')}</button>
      <span className="inspector-hint">{t('Keeps the order\'s length; the end moves with the start.')}</span>
      {problem && <p role="alert" className="ui-full-row ui-flush">{problem}</p>}
      {failure && <p role="alert" className="ui-full-row ui-flush">{errorMessage(failure, 'Failed to move the order.')}</p>}
    </form>
  )
}
