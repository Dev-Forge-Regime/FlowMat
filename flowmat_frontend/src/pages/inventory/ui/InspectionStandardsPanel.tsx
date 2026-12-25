import { useState, type FormEvent } from 'react'
import {
  useInspectionStandardMutations,
  useInspectionStandardsQuery,
  type InspectionStage,
  type InspectionStandardDto,
} from '../../../entities/quality/api/useInspectionStandards'
import {
  EMPTY_STANDARD_FORM,
  STAGES,
  STAGE_LABELS,
  limitsText,
  standardForm,
  standardPayload,
} from '../../../entities/quality/model/standardModel'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { ItemDto } from '../../../shared/types/api'
import { nameOf, t } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

/**
 * Per item, the checks to run and their limits (docs/domain/inspection-standard.md). Inspections can follow a standard,
 * and a run's checklist shows the required ones of what it makes.
 */
export function InspectionStandardsPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const standardsQuery = useInspectionStandardsQuery(projectId)
  const { save, toggle, remove } = useInspectionStandardMutations(projectId)
  const [editing, setEditing] = useState<InspectionStandardDto | null>(null)
  const [form, setForm] = useState(EMPTY_STANDARD_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const all = standardsQuery.data ?? []
  const needle = search.trim().toLowerCase()
  const shown = needle
    ? all.filter((one) => [one.itemCode, one.itemName, one.inspectionType].some((value) => (value ?? '').toLowerCase().includes(needle)))
    : all
  const saveError = formError ?? (save.isError ? errorMessage(save.error) : null)

  function reset() {
    setEditing(null)
    setForm(EMPTY_STANDARD_FORM)
    setFormError(null)
    save.reset()
  }

  function startEdit(standard: InspectionStandardDto) {
    reset()
    setEditing(standard)
    setForm(standardForm(standard))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const payload = standardPayload(form)
    setFormError(payload.error)
    if (!payload.input) return
    const input = editing ? { ...payload.input, itemId: undefined, active: editing.active } : payload.input
    // Keep the item after adding, so its next check is quick to add.
    save.mutate({ standardId: editing?.standardId ?? null, input }, {
      onSuccess: () => (editing ? reset() : setForm({ ...EMPTY_STANDARD_FORM, itemId: form.itemId, stage: form.stage })),
    })
  }

  return (
    <section aria-label={t('Inspection standards')} className="ui-mt24">
      <h3 className="ui-heading--tight">{t('Inspection standards')}</h3>
      <p className="inspector-hint ui-mt0">
        {t('The checks each item gets and their limits. Recording an inspection can follow a standard; required production checks are listed on every run that makes the item.')}
      </p>
      <div className="ui-split ui-split--form-side">
        <div className="ui-scroll-x">
          {standardsQuery.isError && <p role="alert">{errorMessage(standardsQuery.error)}</p>}
          {toggle.isError && <p role="alert">{errorMessage(toggle.error)}</p>}
          {remove.isError && <p role="alert">{errorMessage(remove.error)}</p>}
          {all.length === 0 && !standardsQuery.isPending && <p className="inspector-hint">{t('No standards yet.')}</p>}
          {all.length > 0 && (
            <input value={search} onChange={(event) => setSearch(event.target.value)} aria-label={t('Search standards')}
              placeholder={t('item or check')} data-gap="below-tight" data-width="search" data-size="caption" />
          )}
          {all.length > 0 && (
            <table aria-label={t('Standards')} data-width="full">
              <thead><tr><th>{t('Item')}</th><th>{t('Check')}</th><th>{t('Stage')}</th><th>{t('Limits')}</th><th>{t('Required')}</th><th>{t('Status')}</th><th>{t('Actions')}</th></tr></thead>
              <tbody>{shown.map((standard) => (
                <tr key={standard.standardId} style={{ opacity: standard.active ? 1 : 0.6 }}>
                  <td>{standard.itemCode ?? standard.itemId}</td>
                  <td>{standard.inspectionType}</td>
                  <td>{t(STAGE_LABELS[standard.stage])}</td>
                  <td>{limitsText(standard.standardMin, standard.standardMax, standard.unit)}</td>
                  <td>{standard.required ? t('yes') : t('no')}</td>
                  <td>{nameOf('locationStatus', standard.active ? 'active' : 'inactive')}</td>
                  <td className="ui-nowrap-text">
                    <button type="button" onClick={() => startEdit(standard)}>{t('Edit')}</button>{' '}
                    <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(standard)}>
                      {standard.active ? t('Deactivate') : t('Activate')}
                    </button>{' '}
                    <button type="button" disabled={remove.isPending} onClick={() => {
                      void askConfirm({
                        message: t('Delete the {type} standard of {item}?', { type: standard.inspectionType, item: standard.itemCode ?? standard.itemId }),
                        action: t('Delete'), danger: true,
                      }).then((yes) => { if (yes) remove.mutate(standard.standardId) })
                    }}>{t('Delete')}</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
        <form onSubmit={submit} aria-label={editing ? t('Edit standard') : t('Add standard')}
          className="ui-side-form">
          <h4 className="ui-flush">{editing ? t('Edit {inspectionType}', { inspectionType: editing.inspectionType }) : t('Add standard')}</h4>
          <label className="ui-field">{t('Item')}
            <select value={form.itemId} disabled={Boolean(editing)} onChange={(event) => setForm({ ...form, itemId: event.target.value })}>
              <option value="">{t('Choose...')}</option>
              {items.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
            </select>
          </label>
          <label className="ui-field">{t('Check')}
            <input value={form.inspectionType} maxLength={50} placeholder={t('Moisture, Visual, Weight...')}
              onChange={(event) => setForm({ ...form, inspectionType: event.target.value })} />
          </label>
          <label className="ui-field">{t('Stage')}
            <select value={form.stage} onChange={(event) => setForm({ ...form, stage: event.target.value as InspectionStage })}>
              {STAGES.map((stage) => <option key={stage} value={stage}>{t(STAGE_LABELS[stage])}</option>)}
            </select>
          </label>
          <div className="ui-limit-fields">
            <label className="ui-field">{t('Min')}
              <input inputMode="decimal" value={form.standardMin} onChange={(event) => setForm({ ...form, standardMin: event.target.value })} />
            </label>
            <label className="ui-field">{t('Max')}
              <input inputMode="decimal" value={form.standardMax} onChange={(event) => setForm({ ...form, standardMax: event.target.value })} />
            </label>
            <label className="ui-field">{t('Unit')}
              <input value={form.unit} maxLength={20} onChange={(event) => setForm({ ...form, unit: event.target.value })} />
            </label>
          </div>
          <label className="ui-inline-flex">
            <input type="checkbox" checked={form.required} onChange={(event) => setForm({ ...form, required: event.target.checked })} />
            {t('Required on every run that makes the item')}
          </label>
          <label className="ui-field">{t('Note')}
            <input value={form.note} maxLength={500} onChange={(event) => setForm({ ...form, note: event.target.value })} />
          </label>
          {saveError && <p role="alert" className="ui-danger ui-flush">{saveError}</p>}
          <div className="ui-flex-row">
            <button type="submit" disabled={save.isPending}>{save.isPending ? t('Saving...') : t('Save standard')}</button>
            {editing && <button type="button" onClick={reset}>{t('Cancel')}</button>}
          </div>
        </form>
      </div>
    </section>
  )
}
