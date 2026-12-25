import { dateLocale } from '../../../shared/lib/dateLocale'
import { useMemo, useState, type FormEvent } from 'react'
import {
  fetchEquipmentCalendarVersion,
  useEquipmentAvailabilityQuery,
  useEquipmentCalendarHistoryQuery,
  useEquipmentDayHistoryQuery,
  useEquipmentScheduleMutations,
  useEquipmentScheduleQuery,
  type DowntimeType,
  type EquipmentCalendarVersionLineDto,
} from '../../../entities/catalog/api/useEquipment'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { EquipmentDto } from '../../../shared/types/api'
import {
  DAYS,
  DOWNTIME_TYPES,
  EMPTY_DAY_FORM,
  EMPTY_DOWNTIME_FORM,
  ALL_WEEK_DAYS,
  MAX_RANGE_DAYS,
  MAX_SHIFTS,
  availabilitySummary,
  calendarForm,
  calendarPayload,
  copyableDays,
  dayCount,
  dayLabel,
  dayPayload,
  daySummary,
  downtimePayload,
  equipmentLabel,
  formatHours,
  nextDayShift,
  nextShift,
  nextWeek,
  projectToday,
  shiftSummary,
  splitDowntimes,
  startsOnProblem,
  toggleDay,
  versionForm,
  versionText,
  versionUpcoming,
  type CalendarForm,
  type DayForm,
  type ShiftForm,
} from '../model/equipmentScheduleModel'
import { calendarHistoryText, equipmentDayHistoryText } from '../model/versionHistoryModel'
import { HistoryComparison } from '../../../features/schedule-history/ui/HistoryComparison'
import { OlderHistoryButton } from '../../../features/schedule-history/ui/OlderHistoryButton'
import { useOlderHistory } from '../../../features/schedule-history/model/useOlderHistory'
import { EquipmentChangeovers } from './EquipmentChangeovers'
import { EquipmentSetupPreviewPanel } from './EquipmentSetupPreviewPanel'
import { EquipmentSetupChangeoversPanel } from './EquipmentSetupChangeoversPanel'
import { EquipmentHourlyCostPanel } from './EquipmentHourlyCostPanel'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

function withShift(form: CalendarForm, index: number, change: Partial<ShiftForm>): CalendarForm {
  return { shifts: form.shifts.map((shift, one) => (one === index ? { ...shift, ...change } : shift)) }
}

function withDayShift(form: DayForm, index: number, change: Partial<DayForm['shifts'][number]>): DayForm {
  return { ...form, shifts: form.shifts.map((shift, one) => (one === index ? { ...shift, ...change } : shift)) }
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'short', timeStyle: 'short' })
}

/**
 * One equipment's shift and downtime (docs/domain/equipment-schedule.md). Work order readiness uses them to check whether
 * the equipment has the time an order needs in its planned window.
 */
export function EquipmentSchedulePanel({ equipment, others = [], onClose }: {
  equipment: EquipmentDto
  /** The project's other equipment, to copy day changes to. */
  others?: EquipmentDto[]
  onClose: () => void
}) {
  const scheduleQuery = useEquipmentScheduleQuery(equipment.equipmentId)
  const week = useMemo(() => nextWeek(new Date()), [])
  const availabilityQuery = useEquipmentAvailabilityQuery(equipment.equipmentId, week.from, week.to)
  const { setCalendar, clearCalendar, removeCalendarVersion, setDay, clearDay, clearDays, copyDays, addDowntime, removeDowntime } =
    useEquipmentScheduleMutations(equipment.equipmentId)
  // null: not edited, so the form follows the saved calendar.
  const [editedCalendar, setEditedCalendar] = useState<CalendarForm | null>(null)
  // Empty is today; a later date saves the calendar as the version from then (ADR-014).
  const [startsOn, setStartsOn] = useState('')
  // Why the version is saved, sent as its reason (ADR-017).
  const [note, setNote] = useState('')
  const [savedNote, setSavedNote] = useState<string | null>(null)
  const [downtime, setDowntime] = useState(EMPTY_DOWNTIME_FORM)
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [downtimeError, setDowntimeError] = useState<string | null>(null)
  const [dayForm, setDayForm] = useState(EMPTY_DAY_FORM)
  const [dayError, setDayError] = useState<string | null>(null)
  const [copyTo, setCopyTo] = useState('')
  // A range of dates going back to the calendar at once (D6).
  const [clearFrom, setClearFrom] = useState('')
  const [clearThrough, setClearThrough] = useState('')
  const [copied, setCopied] = useState<string | null>(null)
  const schedule = scheduleQuery.data
  const form = editedCalendar ?? calendarForm(schedule)
  const name = equipment.equipmentCode ?? equipment.equipmentName
  const { current, past } = splitDowntimes(schedule?.downtimes ?? [], new Date())
  const calendarProblem = calendarError
    ?? (setCalendar.isError ? errorMessage(setCalendar.error) : null)
    ?? (clearCalendar.isError ? errorMessage(clearCalendar.error) : null)
    ?? (removeCalendarVersion.isError ? errorMessage(removeCalendarVersion.error) : null)
  const downtimeProblem = downtimeError ?? (addDowntime.isError ? errorMessage(addDowntime.error) : null)
  const dayProblem = dayError
    ?? (setDay.isError ? errorMessage(setDay.error) : null)
    ?? (clearDay.isError ? errorMessage(clearDay.error) : null)
  // The project's date, as the server counts versions and copies (not the browser's).
  const today = projectToday(schedule?.timeZone, new Date())
  const upcoming = copyableDays(schedule?.days ?? [], today)
  const days = dayCount(dayForm)
  const versions = schedule?.versions ?? []
  // A date's own shifts need a calendar on that date (D2), so day changes need a version with shifts.
  const hasShifts = Boolean(schedule?.calendar) || versions.some((line) => !line.alwaysRunning)

  function copy(event: FormEvent) {
    event.preventDefault()
    const target = others.find((one) => one.equipmentId === copyTo)
    if (!target) return
    setCopied(null)
    copyDays.mutate({ toEquipmentId: target.equipmentId, fromDate: today }, {
      onSuccess: () => setCopied(`Copied ${upcoming} day change${upcoming === 1 ? '' : 's'} to ${target.equipmentCode ?? target.equipmentName}.`),
    })
  }

  function saveDay(event: FormEvent) {
    event.preventDefault()
    const payload = dayPayload(dayForm)
    setDayError(payload.error)
    if (payload.input) setDay.mutate({ date: payload.date, input: payload.input }, { onSuccess: () => setDayForm(EMPTY_DAY_FORM) })
  }

  function saveCalendar(event: FormEvent) {
    event.preventDefault()
    const payload = calendarPayload(form)
    const problem = payload.error ?? startsOnProblem(startsOn, today)
    setCalendarError(problem)
    if (!payload.input || problem) return
    const from = startsOn
    setCalendar.mutate({ ...payload.input, ...(from ? { effectiveFrom: from } : {}), ...(note.trim() ? { reason: note.trim() } : {}) },
      { onSuccess: () => changed(from, 'saved') })
  }

  /** Around the clock from Applies from, today when empty; earlier dates keep their shifts (ADR-014 decision 2). */
  function removeCalendar() {
    const problem = startsOnProblem(startsOn, today)
    setCalendarError(problem)
    if (problem) return
    const from = startsOn
    clearCalendar.mutate({ ...(from ? { effectiveFrom: from } : {}), ...(note.trim() ? { reason: note.trim() } : {}) },
      { onSuccess: () => changed(from, 'removed') })
  }

  function changed(from: string, what: 'saved' | 'removed') {
    setEditedCalendar(null)
    setStartsOn('')
    setNote('')
    setSavedNote(from && from > today ? `Calendar ${what} from ${from}; until then the current calendar stays.` : null)
  }

  /** Loads a version that has not started into the form, to change it (ADR-014). */
  function editVersion(line: EquipmentCalendarVersionLineDto) {
    setCalendarError(null)
    fetchEquipmentCalendarVersion(equipment.equipmentId, line.scheduleId).then((version) => {
      setEditedCalendar(versionForm(version))
      setStartsOn(line.effectiveFrom ?? '')
      setNote(version.reason ?? '')
    }, (error: unknown) => setCalendarError(errorMessage(error, 'Failed to load the version.')))
  }

  function saveDowntime(event: FormEvent) {
    event.preventDefault()
    const payload = downtimePayload(downtime)
    setDowntimeError(payload.error)
    if (payload.input) addDowntime.mutate(payload.input, { onSuccess: () => setDowntime(EMPTY_DOWNTIME_FORM) })
  }

  return (
    <section aria-label={t('Schedule of {name}', { name })}
      className="ui-detail ui-detail--boxed ui-stack--12 ui-caption">
      <div className="ui-baseline-split">
        <h3 className="ui-flush">{t('Schedule · {name}', { name })}</h3>
        <button type="button" onClick={onClose}>{t('Close')}</button>
      </div>
      {scheduleQuery.isPending && <p>{t('Loading schedule...')}</p>}
      {scheduleQuery.isError && <p role="alert">{errorMessage(scheduleQuery.error)}</p>}
      {schedule && <>
        <div role="status" className="ui-field">
          <strong>{shiftSummary(schedule.calendar)}</strong>
          {availabilityQuery.data && <span>{availabilitySummary(availabilityQuery.data)}</span>}
        </div>

        <form aria-label={t('Calendar')} onSubmit={saveCalendar} className="ui-toolbar-end">
          {form.shifts.map((shift, index) => {
            // The first shift keeps the plain labels; later ones are numbered.
            const name = index === 0 ? t('Shift') : t('Shift {index}', { index: index + 1 })
            return <div key={index} role="group" aria-label={name}
              className="ui-toolbar-end ui-full-row">
              <label>{t('{name} start', { name })}<input type="time" value={shift.shiftStart} required
                onChange={(event) => setEditedCalendar(withShift(form, index, { shiftStart: event.target.value }))} /></label>
              <label>{t('{name} end', { name })}<input type="time" value={shift.shiftEnd} required
                onChange={(event) => setEditedCalendar(withShift(form, index, { shiftEnd: event.target.value }))} /></label>
              <fieldset className="ui-day-picks">
                <legend>{index === 0 ? t('Work days') : t('{name} days', { name })}</legend>
                {DAYS.map(([day, label]) => <label key={day} className="ui-nowrap-text">
                  <input type="checkbox" checked={shift.workDays.includes(day)}
                    onChange={() => setEditedCalendar(withShift(form, index, { workDays: toggleDay(shift.workDays, day) }))} />{t(label)}
                </label>)}
              </fieldset>
              {form.shifts.length > 1 && <button type="button"
                onClick={() => setEditedCalendar({ shifts: form.shifts.filter((_, one) => one !== index) })}>{t('Remove {name}', { name: name.toLowerCase() })}</button>}
            </div>
          })}
          <button type="button" disabled={form.shifts.length >= MAX_SHIFTS}
            onClick={() => setEditedCalendar({ shifts: [...form.shifts, nextShift(form)] })}>{t('Add shift')}</button>
          <label>{t('Applies from')}<input aria-label={t('Calendar applies from')} type="date" value={startsOn}
            onChange={(event) => setStartsOn(event.target.value)} /></label>
          <label>{t('Note')}<input aria-label={t('Calendar version note')} maxLength={200} value={note}
            onChange={(event) => setNote(event.target.value)} /></label>
          <button type="submit" disabled={setCalendar.isPending}>{setCalendar.isPending ? t('Saving...') : t('Save calendar')}</button>
          {hasShifts && <button type="button" disabled={clearCalendar.isPending}
            onClick={removeCalendar}>{startsOn ? t('Remove calendar from {startsOn}', { startsOn }) : t('Remove calendar')}</button>}
          <span className="inspector-hint ui-full-row">
            {t('Times are in {zone}. A shift that ends at or before its start runs past midnight; the same time is all day. Shifts may touch (06:00–14:00 and 14:00–22:00) but not overlap; up to {max} shifts. Leave Applies from empty for today; earlier dates keep the shifts they had.', { zone: schedule.timeZone, max: MAX_SHIFTS })}
          </span>
          {calendarProblem && <p role="alert" className="ui-full-row ui-flush">{calendarProblem}</p>}
          {savedNote && <p role="status" aria-label={t('Calendar change')} className="ui-full-row ui-flush">{savedNote}</p>}
        </form>
        <CalendarVersions versions={versions} today={today} pending={removeCalendarVersion.isPending}
          onEdit={editVersion} onDelete={(line) => removeCalendarVersion.mutate(line.scheduleId)} />
        <CalendarHistory equipmentId={equipment.equipmentId} />
        <DayHistory equipmentId={equipment.equipmentId} others={others} />

        {hasShifts && <>
          <form aria-label={t('Change a day')} onSubmit={saveDay} className="ui-toolbar-end">
            <label>{t('Day')}<input type="date" value={dayForm.date} required
              onChange={(event) => setDayForm({ ...dayForm, date: event.target.value })} /></label>
            <label>{t('Through')}<input type="date" value={dayForm.through} min={dayForm.date || undefined}
              onChange={(event) => setDayForm({ ...dayForm, through: event.target.value })} /></label>
            {dayForm.through && dayForm.through !== dayForm.date && (
              <span role="group" aria-label={t('Days of the week')} className="ui-chip-group">
                {DAYS.map(([number, label]) => (
                  <label key={number} className="ui-nowrap-text"><input type="checkbox"
                    checked={(dayForm.weekDays ?? ALL_WEEK_DAYS).includes(number)}
                    onChange={() => setDayForm({ ...dayForm, weekDays: toggleDay([...(dayForm.weekDays ?? ALL_WEEK_DAYS)], number) })} />
                    {t(label)}</label>
                ))}
              </span>
            )}
            <label className="ui-nowrap-text"><input type="checkbox" checked={dayForm.closed}
              onChange={(event) => setDayForm({ ...dayForm, closed: event.target.checked })} />{t('Closed all day')}</label>
            {!dayForm.closed && dayForm.shifts.map((shift, index) => {
              const number = index === 0 ? '' : ` ${index + 1}`
              return <span key={index} role="group" aria-label={t('Day shift{number}', { number })} className="ui-toolbar-end">
                <label>{t('From time')}{number}<input type="time" value={shift.shiftStart} required
                  onChange={(event) => setDayForm(withDayShift(dayForm, index, { shiftStart: event.target.value }))} /></label>
                <label>{t('Until')}{number}<input type="time" value={shift.shiftEnd} required
                  onChange={(event) => setDayForm(withDayShift(dayForm, index, { shiftEnd: event.target.value }))} /></label>
                {dayForm.shifts.length > 1 && <button type="button"
                  onClick={() => setDayForm({ ...dayForm, shifts: dayForm.shifts.filter((_, one) => one !== index) })}>
                  {t('Remove day shift')}{number || ' 1'}</button>}
              </span>
            })}
            {!dayForm.closed && <button type="button" disabled={dayForm.shifts.length >= MAX_SHIFTS}
              onClick={() => setDayForm({ ...dayForm, shifts: [...dayForm.shifts, nextDayShift(dayForm)] })}>{t('Add day shift')}</button>}
            <label>{t('Note')}<input value={dayForm.note} maxLength={200}
              onChange={(event) => setDayForm({ ...dayForm, note: event.target.value })} /></label>
            <button type="submit" disabled={setDay.isPending}>
              {setDay.isPending ? t('Saving...') : days > 1 ? t('Save {days} days', { days }) : t('Save day')}</button>
            <span className="inspector-hint ui-full-row">
              {t('A day\'s own shifts replace the calendar\'s for that date, on a project holiday too: close it, shorten it or work a day off. Give a last day (Through) to change every date up to it the same way, up to {max} days; untick days of the week to leave them out.', { max: MAX_RANGE_DAYS })}
            </span>
            {dayProblem && <p role="alert" className="ui-full-row ui-flush">{dayProblem}</p>}
          </form>
          {schedule.days.length > 0 && <table aria-label={t('Day changes')} data-width="full">
            <thead><tr><th className="ui-cell--snug">{t('Day')}</th><th className="ui-cell--snug">{t('Shifts')}</th><th className="ui-cell--snug">{t('Note')}</th><th className="ui-cell--snug">{t('Actions')}</th></tr></thead>
            <tbody>{schedule.days.map((day) => <tr key={day.date}
              style={{ borderTop: '1px solid var(--border)', opacity: day.date < today ? 0.6 : 1 }}>
              <td className="ui-cell--snug">{dayLabel(day.date)}</td><td className="ui-cell--snug">{daySummary(day)}</td><td className="ui-cell--snug">{day.reason ?? '—'}</td>
              <td className="ui-cell--snug"><button type="button" disabled={clearDay.isPending} onClick={() => clearDay.mutate(day.date)}>{t('Remove')}</button></td>
            </tr>)}</tbody>
          </table>}
          {schedule.days.length > 1 && <form aria-label={t('Clear days')} onSubmit={(event) => {
            event.preventDefault()
            if (!clearFrom || !clearThrough || clearThrough < clearFrom) return
            clearDays.mutate({ from: clearFrom, through: clearThrough }, { onSuccess: () => { setClearFrom(''); setClearThrough('') } })
          }} className="ui-toolbar-end">
            <label>{t('Back to the calendar from')}<input type="date" value={clearFrom} required
              onChange={(event) => setClearFrom(event.target.value)} /></label>
            <label>{t('through')}<input type="date" value={clearThrough} required min={clearFrom || undefined}
              onChange={(event) => setClearThrough(event.target.value)} /></label>
            <button type="submit" disabled={clearDays.isPending || !clearFrom || !clearThrough || clearThrough < clearFrom}>
              {t('Clear these days')}</button>
            {clearDays.isError && <p role="alert" className="ui-full-row ui-flush">{errorMessage(clearDays.error)}</p>}
          </form>}
          {schedule.days.length > 0 && others.length > 0 && <form aria-label={t('Copy day changes')} onSubmit={copy}
            className="ui-toolbar-end">
            <label>{t('Copy to')}<select aria-label={t('Copy to')} value={copyTo} onChange={(event) => setCopyTo(event.target.value)}>
              <option value="">{t('Choose equipment')}</option>
              {others.map((one) => <option key={one.equipmentId} value={one.equipmentId}>{equipmentLabel(one)}</option>)}
            </select></label>
            <button type="submit" disabled={!copyTo || upcoming === 0 || copyDays.isPending}>
              {copyDays.isPending ? t('Copying...') : upcoming === 1 ? t('Copy {upcoming} day change', { upcoming }) : t('Copy {upcoming} day changes', { upcoming })}</button>
            <span className="inspector-hint">{t('From today on; the same dates on the other equipment are replaced, its other dates stay.')}</span>
            {copied && <p role="status" className="ui-full-row ui-flush">{copied}</p>}
            {copyDays.isError && <p role="alert" className="ui-full-row ui-flush">{errorMessage(copyDays.error)}</p>}
          </form>}
        </>}

        <form aria-label={t('Add downtime')} onSubmit={saveDowntime} className="ui-toolbar-end">
          <label>{t('Type')}<select value={downtime.downtimeType}
            onChange={(event) => setDowntime({ ...downtime, downtimeType: event.target.value as DowntimeType })}>
            {DOWNTIME_TYPES.map((type) => <option key={type} value={type}>{nameOf('downtimeType', type)}</option>)}
          </select></label>
          <label>{t('Starts')}<input type="datetime-local" value={downtime.startsAt} required
            onChange={(event) => setDowntime({ ...downtime, startsAt: event.target.value })} /></label>
          <label>{t('Ends')}<input type="datetime-local" value={downtime.endsAt} required
            onChange={(event) => setDowntime({ ...downtime, endsAt: event.target.value })} /></label>
          <label>{t('Reason')}<input value={downtime.reason} maxLength={500}
            onChange={(event) => setDowntime({ ...downtime, reason: event.target.value })} /></label>
          <button type="submit" disabled={addDowntime.isPending}>{addDowntime.isPending ? t('Adding...') : t('Add downtime')}</button>
          {downtimeProblem && <p role="alert" className="ui-full-row ui-flush">{downtimeProblem}</p>}
        </form>

        {removeDowntime.isError && <p role="alert">{errorMessage(removeDowntime.error)}</p>}
        {current.length + past.length === 0
          ? <p className="inspector-hint">{t('No downtime recorded.')}</p>
          : <table aria-label={t('Downtime list')} data-width="full">
            <thead><tr><th className="ui-cell--snug">{t('Type')}</th><th className="ui-cell--snug">{t('Starts')}</th><th className="ui-cell--snug">{t('Ends')}</th>
              <th className="ui-cell--snug ui-right">{t('Hours')}</th><th className="ui-cell--snug">{t('Reason')}</th><th className="ui-cell--snug">{t('Actions')}</th></tr></thead>
            <tbody>{[...current, ...past].map((one) => <tr key={one.downtimeId}
              style={{ borderTop: '1px solid var(--border)', opacity: past.includes(one) ? 0.6 : 1 }}>
              <td className="ui-cell--snug">{nameOf('downtimeType', one.downtimeType)}</td><td className="ui-cell--snug">{when(one.startsAt)}</td><td className="ui-cell--snug">{when(one.endsAt)}</td>
              <td className="ui-cell--snug ui-right">{formatHours(one.hours)}</td><td className="ui-cell--snug">{one.reason ?? '—'}</td>
              <td className="ui-cell--snug"><button type="button" disabled={removeDowntime.isPending} onClick={() => {
                void askConfirm({ message: t('Remove this {type} downtime?', { type: nameOf('downtimeType', one.downtimeType) }), action: t('Remove'), danger: true }).then((yes) => { if (yes) removeDowntime.mutate(one.downtimeId) })
              }}>{t('Remove')}</button></td>
            </tr>)}</tbody>
          </table>}

        <EquipmentChangeovers equipment={equipment} />
        <EquipmentSetupChangeoversPanel equipmentId={equipment.equipmentId} projectId={equipment.projectId} />
        <EquipmentSetupPreviewPanel equipmentId={equipment.equipmentId} projectId={equipment.projectId} />
        <EquipmentHourlyCostPanel equipmentId={equipment.equipmentId} projectId={equipment.projectId} />
      </>}
    </section>
  )
}

/**
 * Every save and removal of the calendar's versions with what they held (docs/domain/equipment-schedule.md CV11), loaded
 * when opened.
 */
function CalendarHistory({ equipmentId }: { equipmentId: string }) {
  const [open, setOpen] = useState(false)
  const history = useEquipmentCalendarHistoryQuery(equipmentId, open)
  const latest = !history.isError && Array.isArray(history.data) ? history.data : []
  const older = useOlderHistory(`/equipments/${encodeURIComponent(equipmentId)}/calendar/history/search`, latest)
  const entries = latest.length > 0 ? [...latest, ...older.older] : latest
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('Calendar history')}</summary>
      {history.isError && <p role="alert">{errorMessage(history.error, 'Could not load the calendar history.')}</p>}
      {open && history.isSuccess && entries.length === 0 && <p className="inspector-hint">{t('No saves recorded yet.')}</p>}
      {entries.length > 1 && <HistoryComparison kind="equipment" entries={entries} />}
      {entries.length > 0 && (
        <ul aria-label={t('Calendar history')} className="ui-list ui-tight">
          {entries.map((entry) => <li key={entry.historyId}>{calendarHistoryText(entry)}</li>)}
        </ul>
      )}
      <OlderHistoryButton canLoad={older.canLoad} pending={older.pending} error={older.error} onLoad={() => void older.load()} />
    </details>
  )
}

/**
 * Every change of the equipment's own dates and downtimes with what they held (docs/domain/equipment-schedule.md CV13),
 * loaded when opened. A copy names the equipment it came from.
 */
function DayHistory({ equipmentId, others }: { equipmentId: string; others: EquipmentDto[] }) {
  const [open, setOpen] = useState(false)
  const history = useEquipmentDayHistoryQuery(equipmentId, open)
  const latest = !history.isError && Array.isArray(history.data) ? history.data : []
  const older = useOlderHistory(`/equipments/${encodeURIComponent(equipmentId)}/day-history/search`, latest)
  const entries = latest.length > 0 ? [...latest, ...older.older] : latest
  const label = (id: string) => {
    const found = others.find((one) => one.equipmentId === id)
    return found ? found.equipmentCode || found.equipmentName : 'another equipment'
  }
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('Date and downtime history')}</summary>
      {history.isError && <p role="alert">{errorMessage(history.error, 'Could not load the date history.')}</p>}
      {open && history.isSuccess && entries.length === 0 && <p className="inspector-hint">{t('No changes recorded yet.')}</p>}
      {entries.length > 0 && (
        <ul aria-label={t('Date and downtime history')} className="ui-list ui-tight">
          {entries.map((entry) => <li key={entry.historyId}>{equipmentDayHistoryText(entry, label)}</li>)}
        </ul>
      )}
      <OlderHistoryButton canLoad={older.canLoad} pending={older.pending} error={older.error} onLoad={() => void older.load()} />
    </details>
  )
}

/**
 * The versions of the equipment's calendar (docs/architecture/adr/ADR-014-equipment-calendar-history.md): shown once there is
 * more than one or one still ahead. One that has not started can be loaded into the form (when it has shifts) or deleted.
 */
function CalendarVersions({ versions, today, pending, onEdit, onDelete }: {
  versions: EquipmentCalendarVersionLineDto[]; today: string; pending: boolean
  onEdit: (line: EquipmentCalendarVersionLineDto) => void; onDelete: (line: EquipmentCalendarVersionLineDto) => void
}) {
  if (versions.length < 2 && !versions.some((line) => versionUpcoming(line, today))) return null
  return (
    <div role="group" aria-label={t('Calendar versions')}>
      <strong>{t('Calendar versions')}</strong>
      <ul className="ui-list ui-tight">
        {versions.map((line) => (
          <li key={line.scheduleId}>
            {versionText(line, today)}{line.reason ? ` · ${line.reason}` : ''}
            {versionUpcoming(line, today) && <>
              {!line.alwaysRunning && <>{' '}<button type="button" aria-label={t('Edit version from {effectiveFrom}', { effectiveFrom: line.effectiveFrom ?? '' })}
                onClick={() => onEdit(line)}>{t('Edit')}</button></>}
              {' '}<button type="button" aria-label={t('Delete version from {effectiveFrom}', { effectiveFrom: line.effectiveFrom ?? '' })} disabled={pending}
                onClick={() => onDelete(line)}>{t('Delete')}</button>
            </>}
          </li>
        ))}
      </ul>
    </div>
  )
}
