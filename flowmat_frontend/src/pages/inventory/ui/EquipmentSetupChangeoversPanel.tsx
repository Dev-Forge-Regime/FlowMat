import { useState, type FormEvent } from 'react'
import { useSetupChangeovers, type SetupChangeoverDto } from '../../../entities/catalog/api/useSetupAttributes'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { attributeRows, attributesInput, type AttributeRow } from '../model/setupAttributesModel'
import { SetupAttributeFields } from './SetupAttributeFields'
import { t } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'
interface Draft { id: string; version: number; from: AttributeRow[]; to: AttributeRow[]; priority: string; minutes: string; note: string }
const fresh = (): Draft => ({ id: crypto.randomUUID(), version: 0, from: [], to: [], priority: '', minutes: '', note: '' })
function description(values: Record<string, string>) { return Object.entries(values).map(([key, value]) => `${key}=${value}`).join(', ') || 'Any item' }
export function EquipmentSetupChangeoversPanel({ equipmentId, projectId }: { equipmentId: string; projectId: string }) {
  const { query, save, remove } = useSetupChangeovers(equipmentId, projectId)
  const [draft, setDraft] = useState<Draft>(fresh)
  const [inputError, setInputError] = useState<string | null>(null)
  const status = errorStatus(save.error)
  const unconfirmed = Boolean(save.error) && !(status != null && status >= 400 && status < 500)
  const busy = save.isPending || remove.isPending
  const locked = busy || unconfirmed || query.isError || !query.data
  function change(part: Partial<Draft>) { setDraft({ ...draft, ...part }); setInputError(null) }
  function edit(value: SetupChangeoverDto) {
    save.reset(); remove.reset(); setInputError(null)
    setDraft({ id: value.changeoverId, version: value.version, from: attributeRows(value.fromAttributes), to: attributeRows(value.toAttributes),
      priority: String(value.priority), minutes: String(value.minutes), note: value.note ?? '' })
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    const from = attributesInput(draft.from), to = attributesInput(draft.to)
    const priority = Number(draft.priority), minutes = Number(draft.minutes)
    const error = from.error ?? to.error ?? (!Object.keys(from.attributes).length && !Object.keys(to.attributes).length ? 'Specify from or to attributes. Use the existing default rule for any-to-any.' : null)
      ?? (!Number.isInteger(priority) || priority < 1 || priority > 100000 ? 'Priority must be an integer from 1 to 100000.' : null)
      ?? (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080 ? 'Minutes must be an integer from 1 to 10080.' : null)
    setInputError(error); if (error) return
    try {
      await save.mutateAsync({ changeoverId: draft.id, expectedVersion: draft.version, fromAttributes: from.attributes, toAttributes: to.attributes,
        priority, minutes, note: draft.note.trim() || null })
      setDraft(fresh())
    } catch { /* A failed acknowledgement keeps identity, predicates and loaded version. */ }
  }
  return <section aria-label={t('Setup attribute rules')} className="ui-grid ui-detail">
    <strong>{t('Setup attribute rules')}</strong>
    <p className="inspector-hint ui-flush">{t('Exact item pairs apply first, then attribute rules in ascending priority, then item wildcards and the default. Every named attribute must match. A blank side matches any item.')}</p>
    {query.data?.map((value) => <div key={value.changeoverId} className="ui-entry-row">
      <span className="ui-long-text">{t('Priority {n}:', { n: value.priority })} {description(value.fromAttributes)} → {description(value.toAttributes)} · {t('{count} min', { count: value.minutes })} {value.note && `· ${value.note}`}</span>
      <button type="button" disabled={locked} onClick={() => edit(value)} aria-label={t('Edit setup rule {priority}', { priority: value.priority })}>{t('Edit')}</button>
      <button type="button" disabled={locked} aria-label={t('Delete setup rule {priority}', { priority: value.priority })} onClick={() => {
        void askConfirm({ message: t('Delete setup rule {priority}?', { priority: value.priority }), action: t('Delete'), danger: true }).then((yes) => { if (yes) remove.mutate(value, { onSuccess: () => { if (draft.id === value.changeoverId) setDraft(fresh()) } }) })
      }}>{t('Delete')}</button>
    </div>)}
    {query.data?.length === 0 && <p className="inspector-hint ui-flush">{t('No attribute rules set.')}</p>}
    <form aria-label={t('Setup rule editor')} onSubmit={(event) => void submit(event)} className="ui-grid">
      <SetupAttributeFields label={t('From attribute')} rows={draft.from} disabled={locked} onChange={(from) => change({ from })} />
      <SetupAttributeFields label={t('To attribute')} rows={draft.to} disabled={locked} onChange={(to) => change({ to })} />
      <div className="ui-toolbar-end">
        <label>{t('Rule priority')}<input type="number" min="1" max="100000" step="1" required disabled={locked} value={draft.priority} onChange={(event) => change({ priority: event.target.value })} /></label>
        <label>{t('Rule minutes')}<input type="number" min="1" max="10080" step="1" required disabled={locked} value={draft.minutes} onChange={(event) => change({ minutes: event.target.value })} /></label>
        <label>{t('Rule note')}<input maxLength={500} disabled={locked} value={draft.note} onChange={(event) => change({ note: event.target.value })} /></label>
        <button type="submit" disabled={!query.data || query.isError || query.isFetching || busy}>{draft.version ? t('Save setup rule') : t('Add setup rule')}</button>
        <button type="button" disabled={locked} onClick={() => { setDraft(fresh()); setInputError(null); save.reset(); remove.reset() }}>{t('New setup rule')}</button>
        <button type="button" disabled={busy || query.isFetching} onClick={() => {
          setDraft(fresh()); setInputError(null); save.reset(); remove.reset(); void query.refetch()
        }}>{t('Reload current rules')}</button>
      </div>
    </form>
    {(inputError || save.error || remove.error || query.isError) && <p role="alert">{inputError ?? errorMessage(save.error ?? remove.error ?? query.error)}</p>}
    {unconfirmed && <p role="status">{t('Rule save is unconfirmed. Retry these values to recover the same rule.')}</p>}
    <p className="inspector-hint ui-flush">{t('Lower priority wins among attribute rules. Each active rule has a different priority. Reload discards unsaved edits.')}</p>
  </section>
}
