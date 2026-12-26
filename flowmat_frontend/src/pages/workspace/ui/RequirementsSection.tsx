import { useState, type FormEvent } from 'react'
import { useEquipmentQuery } from '../../../entities/catalog/api/useEquipment'
import { useProjectMembersQuery } from '../../../entities/project/api/useProjectMembersQuery'
import {
  useProcessRequirementsQuery,
  useSaveProcessRequirementsMutation,
  type ProcessRequirementDto,
  type ProcessRequirementInput,
  type RequirementKind,
  type RequirementPer,
} from '../../../entities/workflow/api/useProcessRequirements'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formKey, formSaved, trackSaving, useKeptForm } from '../model/unsavedForms'
import { UnsavedNotice } from './UnsavedNotice'
import { nameOf, t } from '../../../shared/i18n/t'

type Row = { kind: RequirementKind; ref: string; amount: string; unit: string; per: RequirementPer }

const KINDS: { value: RequirementKind; label: string }[] = [
  { value: 'equipment', label: 'Equipment' },
  { value: 'crew', label: 'People' },
  { value: 'skill', label: 'Skill' },
  { value: 'compute', label: 'Compute' },
  { value: 'time', label: 'Time' },
]
const kindLabel = (kind: RequirementKind) => t(KINDS.find((one) => one.value === kind)?.label ?? kind)
const perLabel = (per: RequirementPer) => per === 'output_unit' ? t('per output unit') : t('per batch')
const emptyRow = (): Row => ({ kind: 'time', ref: '', amount: '', unit: 'min', per: 'batch' })

/**
 * What running the node takes (docs/architecture/adr/ADR-043-plan-backwards-from-a-target.md decision 4): equipment, people,
 * skills, compute and time, per batch or per output unit. A plan reads them from the published revision.
 */
export function RequirementsSection({ processId, projectId }: { processId: string; projectId: string }) {
  const query = useProcessRequirementsQuery(processId)
  const save = useSaveProcessRequirementsMutation(processId)
  const equipment = useEquipmentQuery(projectId)
  const members = useProjectMembersQuery(projectId)
  const key = formKey(processId, 'requirements')
  const { form: rows, restored, open, change, close } = useKeptForm<Row[]>(key)
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const names = new Map((equipment.data ?? []).map((one) => [one.equipmentId, one.equipmentCode ?? one.equipmentName]))
  const failure = problem ?? (save.isError ? errorMessage(save.error) : query.isError ? errorMessage(query.error) : null)

  const describe = (requirement: ProcessRequirementDto) => {
    const what = requirement.kind === 'equipment' && requirement.ref ? names.get(requirement.ref) ?? requirement.ref
      : requirement.ref ?? ''
    const amount = requirement.kind === 'time' ? `${requirement.amount} ${nameOf('timeUnit', requirement.unit ?? 'min')}`
      : `${requirement.amount}${requirement.unit ? ` ${requirement.unit}` : ''}`
    return `${kindLabel(requirement.kind)}${what ? ` ${what}` : ''}: ${amount} ${perLabel(requirement.per)}`
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!rows) return
    const input: ProcessRequirementInput[] = []
    for (const row of rows) {
      const amount = Number(row.amount)
      if (!row.amount.trim() || !Number.isFinite(amount) || amount <= 0) {
        setProblem(t('Each requirement needs an amount above 0.'))
        return
      }
      input.push({ kind: row.kind, ref: row.ref.trim() || null, amount, unit: row.unit.trim() || null, per: row.per })
    }
    setProblem(null)
    try {
      await trackSaving(save.mutateAsync(input))
      formSaved(key, rows)
      setSaved(true)
    } catch {
      // Said below the form, from the mutation.
    }
  }

  const set = (index: number, patch: Partial<Row>) =>
    change((current) => current.map((row, at) => at === index ? { ...row, ...patch } : row))

  return (
    <section aria-label={t('Requirements')} className="inspector__section ui-detail">
      <h4 className="ui-bar--flush">{t('Requirements')}</h4>
      {query.isPending && <p>{t('Loading...')}</p>}
      {query.data && !rows && (
        <>
          {query.data.length === 0
            ? <p className="inspector-hint ui-para">{t('Nothing yet: add the equipment, people and time a run takes.')}</p>
            : <ul className="ui-list ui-para">{query.data.map((one) =>
              <li key={one.processRequirementId}>{describe(one)}</li>)}</ul>}
          <button type="button" onClick={() => {
            open(query.data.map((one): Row => ({ kind: one.kind, ref: one.ref ?? '', amount: String(one.amount),
              unit: one.unit ?? '', per: one.per })))
            setProblem(null)
            setSaved(false)
            save.reset()
          }}>{t('Edit requirements')}</button>
        </>
      )}
      {saved && !rows && <p className="inspector-hint ui-follow">{t('Saved. Plans use them once a revision is published.')}</p>}
      {rows && (
        <form aria-label={t('Edit requirements')} onSubmit={submit} className="ui-grid">
          {restored && <UnsavedNotice onDiscard={() => { close(); setProblem(null) }} />}
          {rows.map((row, index) => (
            <fieldset key={index} aria-label={t('Requirement {index}', { index: index + 1 })} className="ws-requirement">
              <select aria-label={t('Kind')} value={row.kind} onChange={(event) => {
                const kind = event.target.value as RequirementKind
                set(index, { kind, ref: '', unit: kind === 'time' ? 'min' : '' })
              }}>
                {KINDS.map((one) => <option key={one.value} value={one.value}>{t(one.label)}</option>)}
              </select>
              {row.kind === 'equipment' && (
                <select aria-label={t('Equipment')} value={row.ref} onChange={(event) => set(index, { ref: event.target.value })}>
                  <option value="">{t('Any equipment')}</option>
                  {(equipment.data ?? []).map((one) =>
                    <option key={one.equipmentId} value={one.equipmentId}>{one.equipmentCode ?? one.equipmentName}</option>)}
                </select>
              )}
              {row.kind === 'crew' && (
                <select aria-label={t('Person')} value={row.ref} onChange={(event) => set(index, { ref: event.target.value })}>
                  <option value="">{t('Anyone (time not held to a shift)')}</option>
                  {(members.data ?? []).map((one) => <option key={one.userId} value={one.userId}>{one.userId}</option>)}
                </select>
              )}
              {(row.kind === 'skill' || row.kind === 'compute') && (
                <input aria-label={t('Name')} value={row.ref} placeholder={t('What')} onChange={(event) => set(index, { ref: event.target.value })} />
              )}
              <input aria-label={t('Amount')} inputMode="decimal" value={row.amount} placeholder={t('Amount')}
                onChange={(event) => set(index, { amount: event.target.value })} />
              {row.kind === 'time' && (
                <select aria-label={t('Time unit')} value={row.unit} onChange={(event) => set(index, { unit: event.target.value })}>
                  <option value="s">{t('seconds')}</option>
                  <option value="min">{t('minutes')}</option>
                  <option value="h">{t('hours')}</option>
                </select>
              )}
              <select aria-label={t('Per')} value={row.per} onChange={(event) => set(index, { per: event.target.value as RequirementPer })}>
                <option value="batch">{t('per batch')}</option>
                <option value="output_unit">{t('per output unit')}</option>
              </select>
              <button type="button" onClick={() => change((current) => current.filter((_, at) => at !== index))}>{t('Remove')}</button>
            </fieldset>
          ))}
          <button type="button" disabled={rows.length >= 20} onClick={() => change((current) => [...current, emptyRow()])}>
            {t('Add requirement')}
          </button>
          <div className="ui-control-row">
            <button type="submit" disabled={save.isPending}>{save.isPending ? t('Saving...') : t('Save requirements')}</button>
            <button type="button" onClick={() => { close(); setProblem(null) }}>{t('Cancel')}</button>
          </div>
        </form>
      )}
      {failure && <p role="alert" className="ui-danger ui-follow">{failure}</p>}
    </section>
  )
}
