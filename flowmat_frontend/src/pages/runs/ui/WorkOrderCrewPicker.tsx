import { useState } from 'react'
import {
  useSetWorkOrderCrewMutation, useWorkOrderCrewQuery, type WorkOrderCrewInput,
} from '../../../entities/production/api/useWorkOrderCrew'
import { useWorkerCalendarsQuery } from '../../../entities/workforce/api/useWorkerCalendars'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { WorkOrderDto } from '../../../shared/types/api'
import { weeklyText } from '../../project-settings/model/workerCalendarModel'
import { crewText, sharesValid } from '../model/crewModel'
import { t } from '../../../shared/i18n/t'

/**
 * The people a work order needs and their time in its planned window (docs/domain/worker-calendar.md WC15). Changed until the
 * order is completed or cancelled; readiness then checks that they work in the window.
 */
export function WorkOrderCrewPicker({ order, projectId }: { order: WorkOrderDto; projectId: string }) {
  const crew = useWorkOrderCrewQuery(order.workOrderId)
  const workers = useWorkerCalendarsQuery(projectId)
  const save = useSetWorkOrderCrewMutation(order.workOrderId)
  // Null until something is changed: the boxes show the saved crew and shares.
  const [picked, setPicked] = useState<WorkOrderCrewInput | null>(null)
  const members = Array.isArray(crew.data?.members) ? crew.data.members : []
  const saved: WorkOrderCrewInput = members.map((member) => ({ userId: member.userId, sharePercent: member.sharePercent ?? 100 }))
  const chosen = picked ?? saved
  const people = Array.isArray(workers.data) ? workers.data : []
  const closed = order.workOrderStatus === 'completed' || order.workOrderStatus === 'cancelled'
  const changed = picked !== null && (picked.length !== saved.length
    || picked.some((one, index) => one.userId !== saved[index]?.userId || one.sharePercent !== saved[index]?.sharePercent))
  const valid = sharesValid(chosen)

  function toggle(userId: string, on: boolean) {
    setPicked((current) => {
      const base = current ?? saved
      return on ? [...base, { userId, sharePercent: 100 }] : base.filter((one) => one.userId !== userId)
    })
  }

  function setShare(userId: string, sharePercent: number) {
    setPicked((current) => (current ?? saved).map((one) => (one.userId === userId ? { ...one, sharePercent } : one)))
  }

  return (
    <div role="group" aria-label={t('Crew')} className="ui-caption ui-mb2">
      <strong>{t('Crew')}</strong>{' '}
      <span>{crewText(members)}</span>
      {crew.isError && <p role="alert">{errorMessage(crew.error, t('Failed to load the crew.'))}</p>}
      {!closed && (
        <details className="ui-mt1">
          <summary>{t('Choose crew')}</summary>
          {people.map((person) => {
            const mine = chosen.find((one) => one.userId === person.userId)
            return (
              <div key={person.userId} className="ui-choice">
                <label>
                  <input type="checkbox" checked={Boolean(mine)}
                    onChange={(event) => toggle(person.userId, event.target.checked)} />{' '}
                  {person.userId} · {weeklyText(person)}
                </label>
                {mine && (
                  <label>
                    <input aria-label={t('{userId} share', { userId: person.userId })} type="number" min={1} max={100} step={1} data-width="percent"
                      value={Number.isNaN(mine.sharePercent) ? '' : mine.sharePercent}
                      onChange={(event) => setShare(person.userId, event.target.valueAsNumber)} /> %
                  </label>
                )}
              </div>
            )
          })}
          {!valid && <p role="alert">{t('Each share must be a whole number from 1 to 100.')}</p>}
          <button type="button" disabled={!changed || !valid || save.isPending}
            onClick={() => {
              const submitted = chosen
              save.mutate(submitted, { onSuccess: () => setPicked(current => current === submitted ? null : current) })
            }}>
            {save.isPending ? t('Saving...') : t('Save crew')}
          </button>
        </details>
      )}
      {save.isError && <p role="alert">{errorMessage(save.error, t('Failed to save the crew.'))}</p>}
    </div>
  )
}
