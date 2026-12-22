import { useRef, useState, type FormEvent } from 'react'
import { useHolidayMutations, useHolidaysQuery } from '../../../entities/catalog/api/useEquipment'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { t } from '../../../shared/i18n/t'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "Wed" for 2032-03-03; read as a calendar date, not an instant, so no time zone moves it. */
function weekday(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
}

/**
 * The project's holidays (docs/domain/equipment-schedule.md "휴일"): no calendar shift starts on them, for every piece of
 * equipment with a calendar. Equipment without a calendar is available around the clock and is not affected.
 */
export function HolidaysPanel({ projectId }: { projectId: string }) {
  const holidaysQuery = useHolidaysQuery(projectId)
  const { add, remove } = useHolidayMutations(projectId)
  const inputRevision = useRef(0)
  const [date, setDate] = useState('')
  const [name, setName] = useState('')
  const holidays = holidaysQuery.data ?? []
  const today = new Date().toISOString().slice(0, 10)
  const upcoming = holidays.filter((holiday) => holiday.date >= today).length

  function submit(event: FormEvent) {
    event.preventDefault()
    const submittedRevision = inputRevision.current
    add.mutate(
      { date, name: name.trim() || undefined },
      {
        onSuccess: () => {
          if (inputRevision.current !== submittedRevision) return
          setDate('')
          setName('')
        },
      },
    )
  }

  const error = add.error ?? remove.error
  return (
    <details aria-label={t('Holidays')} className="ui-detail">
      <summary>
        {t('Holidays')} <span className="inspector-hint">{t('{count} upcoming', { count: upcoming })}</span>
      </summary>
      <p className="inspector-hint ui-mb6 ui-follow--snug">
        {t('No calendar shift starts on these dates. A night shift that starts the evening before still runs. Equipment without a calendar is not affected.')}
      </p>
      <form onSubmit={submit} className="ui-toolbar-end ui-caption">
        <label className="ui-field">
          <span>{t('Date')}</span>
          <input type="date" value={date} onChange={(e) => { inputRevision.current += 1; setDate(e.target.value) }} required />
        </label>
        <label className="ui-field ui-field--fill-tight">
          <span>{t('Name')}</span>
          <input value={name} maxLength={100} onChange={(e) => { inputRevision.current += 1; setName(e.target.value) }} placeholder={t('e.g. Founding day')} />
        </label>
        <button type="submit" disabled={add.isPending || !date}>
          {t('Add holiday')}
        </button>
      </form>
      {error && <p className="ui-danger ui-caption ui-flush ui-follow--snug">{errorMessage(error, 'The holiday change failed.')}</p>}
      {holidays.length === 0 ? (
        <p className="inspector-hint">{t('No holidays yet.')}</p>
      ) : (
        <table data-width="full" data-gap="above">
          <tbody>
            {holidays.map((holiday) => (
              <tr key={holiday.holidayId} className="ui-row" style={{ opacity: holiday.date < today ? 0.55 : 1 }}>
                <td className="ui-cell--snug ui-nowrap-text">
                  {holiday.date} <span className="inspector-hint">{weekday(holiday.date)}</span>
                </td>
                <td className="ui-cell--snug ui-cell--grow">{holiday.name ?? ''}</td>
                <td className="ui-cell--snug">
                  <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(holiday.holidayId)} data-act="tiny">
                    {t('Remove')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  )
}
