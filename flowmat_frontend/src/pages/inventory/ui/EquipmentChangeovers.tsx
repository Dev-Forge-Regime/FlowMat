import { useState, type FormEvent } from 'react'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import {
  useEquipmentChangeoverMutations,
  useEquipmentChangeoversQuery,
} from '../../../entities/catalog/api/useEquipmentChangeovers'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { EquipmentDto } from '../../../shared/types/api'
import {
  EMPTY_CHANGEOVER_FORM,
  LONGEST_CHANGEOVER_MINUTES,
  changeoverPayload,
  changeoverSide,
  formatMinutes,
  parseMinutes,
} from '../model/changeoverModel'
import { pickableItems } from '../model/itemStatusModel'
import { t } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

/**
 * How long the equipment takes to switch from making one item to another (docs/domain/equipment-changeover.md). Work
 * order readiness adds the time when the order planned before on the same equipment makes something else.
 */
export function EquipmentChangeovers({ equipment }: { equipment: EquipmentDto }) {
  const rulesQuery = useEquipmentChangeoversQuery(equipment.equipmentId)
  const items = pickableItems(useItemsQuery(equipment.projectId).data ?? [])
  const { add, update, remove } = useEquipmentChangeoverMutations(equipment.equipmentId)
  const [form, setForm] = useState(EMPTY_CHANGEOVER_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ changeoverId: string; minutes: string; note: string | null } | null>(null)
  const rules = rulesQuery.data ?? []
  const problem = formError ?? (add.isError ? errorMessage(add.error) : null)

  function submit(event: FormEvent) {
    event.preventDefault()
    const payload = changeoverPayload(form, rules)
    setFormError(payload.error)
    if (payload.input) add.mutate(payload.input, { onSuccess: () => setForm(EMPTY_CHANGEOVER_FORM) })
  }

  function saveEdit() {
    if (!editing) return
    const minutes = parseMinutes(editing.minutes)
    if (minutes === null) return
    update.mutate({ changeoverId: editing.changeoverId, minutes, note: editing.note }, { onSuccess: () => setEditing(null) })
  }

  return (
    <div role="group" aria-label={t('Changeovers')} className="ui-grid">
      <h4 className="ui-flush">{t('Changeovers')}</h4>
      <span className="inspector-hint">
        {t('Time to switch from making one item to the next. Exact item pairs apply before attribute rules, item wildcards and the default; making the same item again needs none unless that pair is set.')}
      </span>
      {rulesQuery.isError && <p role="alert">{errorMessage(rulesQuery.error)}</p>}
      <form aria-label={t('Add changeover')} onSubmit={submit} className="ui-toolbar-end">
        <label>{t('From item')}<select value={form.fromItemId} onChange={(event) => setForm({ ...form, fromItemId: event.target.value })}>
          <option value="">{t('Any item')}</option>
          {items.map((item) => <option key={item.itemId} value={item.itemId}>{changeoverSide(item.itemCode, item.itemName)}</option>)}
        </select></label>
        <label>{t('To item')}<select value={form.toItemId} onChange={(event) => setForm({ ...form, toItemId: event.target.value })}>
          <option value="">{t('Any item')}</option>
          {items.map((item) => <option key={item.itemId} value={item.itemId}>{changeoverSide(item.itemCode, item.itemName)}</option>)}
        </select></label>
        <label>{t('Minutes')}<input type="number" min={1} max={LONGEST_CHANGEOVER_MINUTES} step={1} value={form.minutes} required
          data-width="compact" onChange={(event) => setForm({ ...form, minutes: event.target.value })} /></label>
        <label>{t('Note')}<input value={form.note} maxLength={500} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
        <button type="submit" disabled={add.isPending}>{add.isPending ? t('Adding...') : t('Add changeover')}</button>
        {problem && <p role="alert" className="ui-full-row ui-flush">{problem}</p>}
      </form>
      {update.isError && <p role="alert">{errorMessage(update.error)}</p>}
      {remove.isError && <p role="alert">{errorMessage(remove.error)}</p>}
      {rules.length === 0
        ? <p className="inspector-hint">{t('No changeover times set for item pairs or the default.')}</p>
        : <table aria-label={t('Changeover list')} data-width="full">
          <thead><tr><th className="ui-cell--snug">{t('From item')}</th><th className="ui-cell--snug">{t('To item')}</th><th className="ui-cell--snug">{t('Time')}</th><th className="ui-cell--snug">{t('Note')}</th>
            <th className="ui-cell--snug">{t('Actions')}</th></tr></thead>
          <tbody>{rules.map((rule) => {
            const isEditing = editing?.changeoverId === rule.changeoverId
            return <tr key={rule.changeoverId} className="ui-row--top">
              <td className="ui-cell--snug">{changeoverSide(rule.fromItemCode, rule.fromItemName)}</td>
              <td className="ui-cell--snug">{changeoverSide(rule.toItemCode, rule.toItemName)}</td>
              <td className="ui-cell--snug">{isEditing
                ? <input type="number" aria-label={t('New minutes')} min={1} max={LONGEST_CHANGEOVER_MINUTES} step={1} value={editing.minutes}
                  data-width="compact" onChange={(event) => setEditing({ ...editing, minutes: event.target.value })} />
                : formatMinutes(rule.minutes)}</td>
              <td className="ui-cell--snug">{rule.note ?? '—'}</td>
              <td className="ui-cell--snug ui-nowrap-text">{isEditing
                ? <>
                  <button type="button" disabled={update.isPending || parseMinutes(editing.minutes) === null} onClick={saveEdit}>{t('Save')}</button>{' '}
                  <button type="button" onClick={() => setEditing(null)}>{t('Cancel')}</button>
                </>
                : <>
                  <button type="button"
                    onClick={() => setEditing({ changeoverId: rule.changeoverId, minutes: String(rule.minutes), note: rule.note })}>
                    {t('Change time')}</button>{' '}
                  <button type="button" disabled={remove.isPending} onClick={() => {
                    void askConfirm({ message: t('Remove this changeover?'), action: t('Remove'), danger: true }).then((yes) => { if (yes) remove.mutate(rule.changeoverId) })
                  }}>{t('Remove')}</button>
                </>}</td>
            </tr>
          })}</tbody>
        </table>}
    </div>
  )
}
