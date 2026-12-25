import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse, unwrapApiVoidResponse } from '../../../shared/api/unwrapApiResponse'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ApiEnvelope, EquipmentDto } from '../../../shared/types/api'
import {
  EMPTY_DETAILS_FORM, detailsForm, detailsPayload, equipmentCsv, filterEquipment, makerModel, perHour, statusChangeText,
  type EquipmentDetailsForm,
} from '../model/equipmentModel'
import { EquipmentSchedulePanel } from './EquipmentSchedulePanel'
import { EquipmentLoadBoard } from './EquipmentLoadBoard'
import { HolidaysPanel } from './HolidaysPanel'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'
import { FilterChips } from '../../../shared/ui/FilterChips'
import { EmptyState, LoadingState } from '../../../shared/ui/States'

const emptyForm = { equipmentCode: '', equipmentName: '', equipmentType: '', equipmentStatus: 'active' }

const DETAIL_FIELDS: { key: Exclude<keyof EquipmentDetailsForm, 'concurrentWorkOrders'>; label: string; number?: boolean }[] = [
  { key: 'manufacturer', label: 'Manufacturer' },
  { key: 'modelName', label: 'Model' },
  { key: 'serialNo', label: 'Serial no.' },
  { key: 'location', label: 'Location' },
  { key: 'capacityPerHour', label: 'Capacity / hour', number: true },
  { key: 'efficiencyPercent', label: 'Efficiency %', number: true },
  { key: 'powerKwh', label: 'Power kWh', number: true },
  { key: 'waterLiter', label: 'Water L', number: true },
]

export function EquipmentPanel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient()
  const queryKey = ['equipment', projectId]
  const equipmentQuery = useQuery({
    queryKey,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<EquipmentDto[]>>(
      `/equipments?projectId=${encodeURIComponent(projectId)}`,
    )),
    enabled: Boolean(projectId),
  })
  const [editingId, setEditingId] = useState<string | null>(null)
  // Why the status changes; kept in the equipment's status history (docs/domain/equipment.md).
  const [statusNote, setStatusNote] = useState('')
  const statusHistoryQuery = useQuery({
    queryKey: [...queryKey, 'status-history', editingId],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<{
      previousStatus: string | null; equipmentStatus: string; note: string | null; changedBy: string; changedAt: string
    }[]>>(`/equipments/${encodeURIComponent(editingId ?? '')}/status-history`)),
    enabled: Boolean(editingId),
  })
  const [form, setForm] = useState(emptyForm)
  const [details, setDetails] = useState(EMPTY_DETAILS_FORM)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [scheduleId, setScheduleId] = useState<string | null>(null)
  const [loadOpen, setLoadOpen] = useState(false)
  const all = equipmentQuery.data ?? []
  const shown = filterEquipment(all, search, statusFilter)
  const scheduled = all.find((equipment) => equipment.equipmentId === scheduleId)

  function download() {
    const url = URL.createObjectURL(new Blob([equipmentCsv(shown)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `equipment-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const save = useMutation({
    mutationFn: async () => {
      const parsed = detailsPayload(details)
      if (parsed.error !== null) throw new Error(parsed.error)
      const payload = editingId
        ? { equipmentName: form.equipmentName, equipmentType: form.equipmentType, equipmentStatus: form.equipmentStatus, details: parsed.details,
            statusNote: statusNote.trim() || null }
        : { projectId, equipmentCode: form.equipmentCode || null, equipmentName: form.equipmentName, equipmentType: form.equipmentType,
            details: parsed.details }
      const path = editingId ? `/equipments/${encodeURIComponent(editingId)}` : '/equipments'
      const response = editingId
        ? await httpClient.put<ApiEnvelope<EquipmentDto>>(path, payload)
        : await httpClient.post<ApiEnvelope<EquipmentDto>>(path, payload)
      return unwrapApiResponse(response)
    },
    onSuccess: () => {
      setEditingId(null)
      setForm(emptyForm)
      setDetails(EMPTY_DETAILS_FORM)
      setStatusNote('')
      void queryClient.invalidateQueries({ queryKey })
      void queryClient.invalidateQueries({ queryKey: ['equipment-load', projectId] })
    },
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      unwrapApiVoidResponse(await httpClient.delete<ApiEnvelope<null>>(`/equipments/${encodeURIComponent(id)}`))
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey })
      void queryClient.invalidateQueries({ queryKey: ['equipment-load', projectId] })
    },
  })

  function edit(equipment: EquipmentDto) {
    setEditingId(equipment.equipmentId)
    setForm({ equipmentCode: equipment.equipmentCode ?? '', equipmentName: equipment.equipmentName,
      equipmentType: equipment.equipmentType, equipmentStatus: equipment.equipmentStatus })
    setDetails(detailsForm(equipment.details))
    setStatusNote('')
    save.reset()
  }

  function cancel() {
    setEditingId(null)
    setForm(emptyForm)
    setDetails(EMPTY_DETAILS_FORM)
    save.reset()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    save.mutate()
  }

  return <div className="equipment-panel-layout ui-columns">
    <section className="ui-scroll-x">
      <h2>{t('Equipment')}</h2>
      {equipmentQuery.isPending && <LoadingState message={t('Loading equipment...')} />}
      {equipmentQuery.isError && <p role="alert">{errorMessage(equipmentQuery.error)}</p>}
      {remove.isError && <p role="alert">{errorMessage(remove.error)}</p>}
      {equipmentQuery.data?.length === 0 && <EmptyState message={t('No equipment has been added.')} />}
      {all.length > 0 && <div role="search" aria-label={t('Filter equipment')}
        className="ui-wrap-row ui-mb2 ui-caption">
        <input value={search} onChange={(event) => setSearch(event.target.value)} aria-label={t('Search equipment')}
          placeholder={t('code, name, maker, model, serial or location')} data-width="note" />
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label={t('Equipment status')}>
          <option value="">{t('any status')}</option><option value="active">{t('active')}</option>
          <option value="inactive">{t('inactive')}</option><option value="maintenance">{t('maintenance')}</option>
        </select>
        {shown.length !== all.length && <span className="inspector-hint">{t('{shown} of {all}', { shown: shown.length, all: all.length })}</span>}
        <button type="button" disabled={shown.length === 0} data-act="tiny" onClick={download}>{t('Download CSV')}</button>
        <FilterChips chips={[
          ...(search.trim() ? [{ key: 'text', label: t('Search: {text}', { text: search.trim() }), remove: () => setSearch('') }] : []),
          ...(statusFilter ? [{ key: 'status', label: t('Status: {value}', { value: nameOf('equipmentStatus', statusFilter) }), remove: () => setStatusFilter('') }] : []),
        ]} />
      </div>}
      {all.length > 0 && shown.length === 0 && <EmptyState message={t('No equipment matches the filter.')}>
        <button type="button" onClick={() => {
          setSearch('')
          setStatusFilter('')
        }}>{t('Clear the filter')}</button>
      </EmptyState>}
      {shown.length > 0 && <table aria-label={t('Equipment')} data-width="full">
        <thead><tr><th>{t('Code')}</th><th>{t('Name')}</th><th>{t('Type')}</th><th>{t('Status')}</th><th>{t('Maker / model')}</th><th>{t('Location')}</th>
          <th>{t('Per hour')}</th><th>{t('Actions')}</th></tr></thead>
        <tbody>{shown.map((equipment) => <tr key={equipment.equipmentId}>
          <td>{equipment.equipmentCode ?? '—'}</td><td>{equipment.equipmentName}</td>
          <td>{equipment.equipmentType}</td><td>{nameOf('equipmentStatus', equipment.equipmentStatus)}
            {equipment.details?.concurrentWorkOrders && <div className="inspector-hint">{t('side by side')}
              {equipment.details.concurrentLimit ? ` · ${t('up to {concurrentLimit}', { concurrentLimit: equipment.details.concurrentLimit })}` : ''}</div>}</td>
          <td>{makerModel(equipment.details) || '—'}
            {equipment.details?.serialNo && <div className="inspector-hint">S/N {equipment.details.serialNo}</div>}</td>
          <td>{equipment.details?.location ?? '—'}</td>
          <td>{perHour(equipment.details, formatQty) || '—'}</td>
          <td className="ui-nowrap-text"><button type="button" onClick={() => edit(equipment)}>{t('Edit')}</button>{' '}
            <button type="button" aria-pressed={scheduleId === equipment.equipmentId}
              onClick={() => setScheduleId((current) => (current === equipment.equipmentId ? null : equipment.equipmentId))}>
              {t('Schedule')}</button>{' '}
            <button type="button" disabled={remove.isPending} onClick={() => {
              void askConfirm({ message: t('Delete {name}?', { name: equipment.equipmentName }), action: t('Delete'), danger: true }).then((yes) => { if (yes) remove.mutate(equipment.equipmentId) })
            }}>{t('Delete')}</button></td>
        </tr>)}</tbody>
      </table>}
      {scheduled && <EquipmentSchedulePanel key={scheduled.equipmentId} equipment={scheduled}
        others={all.filter((one) => one.equipmentId !== scheduled.equipmentId)} onClose={() => setScheduleId(null)} />}
      <details className="ui-detail" onToggle={(event) => setLoadOpen(event.currentTarget.open)}>
        <summary>{t('Load by week')}</summary>
        {loadOpen && <EquipmentLoadBoard projectId={projectId} />}
      </details>
      <HolidaysPanel projectId={projectId} />
    </section>
    <form onSubmit={submit} className="ui-stack ui-page--start">
      <h2>{editingId ? t('Edit equipment') : t('Add equipment')}</h2>
      <label>{t('Code')}<input value={form.equipmentCode} disabled={Boolean(editingId)} maxLength={50}
        onChange={(event) => setForm({ ...form, equipmentCode: event.target.value })} /></label>
      <label>{t('Name')}<input value={form.equipmentName} required maxLength={100}
        onChange={(event) => setForm({ ...form, equipmentName: event.target.value })} /></label>
      <label>{t('Type')}<input value={form.equipmentType} required maxLength={50}
        onChange={(event) => setForm({ ...form, equipmentType: event.target.value })} /></label>
      {editingId && <label>{t('Status')}<select aria-label={t('Status')} value={form.equipmentStatus}
        onChange={(event) => setForm({ ...form, equipmentStatus: event.target.value })}>
        <option value="active">{nameOf('equipmentStatus', 'Active')}</option><option value="inactive">{nameOf('equipmentStatus', 'Inactive')}</option>
        <option value="maintenance">{nameOf('equipmentStatus', 'Maintenance')}</option>
      </select></label>}
      {editingId && form.equipmentStatus !== all.find((one) => one.equipmentId === editingId)?.equipmentStatus && (
        <label>{t('Status note')}<input value={statusNote} maxLength={200} placeholder={t('why, such as bearing replaced')}
          onChange={(event) => setStatusNote(event.target.value)} /></label>
      )}
      <fieldset className="ui-grid ui-fieldset">
        <legend className="ui-caption">{t('Details (optional)')}</legend>
        {DETAIL_FIELDS.map((field) => <label key={field.key}>{t(field.label)}<input
          value={details[field.key]}
          {...(field.number ? { type: 'number', min: 0, step: 'any', inputMode: 'decimal' as const } : { maxLength: 100 })}
          onChange={(event) => setDetails({ ...details, [field.key]: event.target.value })} /></label>)}
        <label><input type="checkbox" checked={details.concurrentWorkOrders}
          onChange={(event) => setDetails({ ...details, concurrentWorkOrders: event.target.checked })} /> {t('Runs several work orders at once')}</label>
        {details.concurrentWorkOrders && <label>{t('At most at once')}<input type="number" step={1} inputMode="numeric" placeholder={t('no limit')}
          value={details.concurrentLimit} onChange={(event) => setDetails({ ...details, concurrentLimit: event.target.value })} /></label>}
        <span className="inspector-hint">{t('Plans then let its work orders overlap, and the load board does not call it overloaded.')}</span>
      </fieldset>
      {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
      <button type="submit" disabled={save.isPending}>{save.isPending ? t('Saving...') : t('Save')}</button>
      {editingId && <button type="button" onClick={cancel}>{t('Cancel')}</button>}
      {editingId && (statusHistoryQuery.data ?? []).length > 0 && (
        <div aria-label={t('Status history')} className="ui-caption">
          <strong>{t('Status history')}</strong>
          <ul className="ui-list ui-under">
            {(statusHistoryQuery.data ?? []).slice(0, 8).map((change, index) => (
              <li key={`${change.changedAt}-${index}`}>
                {statusChangeText(change)}{' '}
                <span className="inspector-hint">· {change.changedBy} · {new Date(change.changedAt).toLocaleString(dateLocale())}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  </div>
}
