import { useMemo, useState, type FormEvent } from 'react'
import { useUnitsQuery } from '../../../entities/catalog/api/useUnitsQuery'
import {
  useCreateUnitMutation,
  useDeactivateUnitMutation,
  useUpdateUnitMutation,
} from '../../../entities/catalog/api/useSaveUnitMutation'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { UnitDto } from '../../../shared/types/api'
import { UNIT_TYPES } from '../model/itemOptions'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'
import { LoadingState } from '../../../shared/ui/States'

const EMPTY_FORM = { unitCode: '', unitName: '', unitType: 'count', baseUnitCode: '', conversionRate: '' }

/** Global unit master. Everyone can read; editing needs the master_data:manage permission. */
export function UnitsPanel({ canManage }: { canManage: boolean }) {
  const [showInactive, setShowInactive] = useState(false)
  const unitsQuery = useUnitsQuery(showInactive)
  const units = useMemo(() => unitsQuery.data ?? [], [unitsQuery.data])

  const createMutation = useCreateUnitMutation()
  const updateMutation = useUpdateUnitMutation()
  const deactivateMutation = useDeactivateUnitMutation()

  const [editing, setEditing] = useState<UnitDto | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)

  const baseUnitsForType = units.filter(
    (unit) => unit.baseUnitCode === null && unit.activeYn === 'Y' && unit.unitType === form.unitType.trim().toLowerCase(),
  )

  function resetForm() {
    setEditing(null)
    setForm(EMPTY_FORM)
    createMutation.reset()
    updateMutation.reset()
  }

  function startEdit(unit: UnitDto) {
    setEditing(unit)
    setForm({
      unitCode: unit.unitCode,
      unitName: unit.unitName,
      unitType: unit.unitType,
      baseUnitCode: unit.baseUnitCode ?? '',
      conversionRate: String(unit.conversionRate),
    })
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    try {
      if (editing) {
        await updateMutation.mutateAsync({
          unitId: editing.unitId,
          unitName: form.unitName.trim(),
          conversionRate: editing.baseUnitCode ? Number(form.conversionRate) : undefined,
        })
      } else {
        await createMutation.mutateAsync({
          unitCode: form.unitCode.trim(),
          unitName: form.unitName.trim(),
          unitType: form.unitType.trim(),
          baseUnitCode: form.baseUnitCode || undefined,
          conversionRate: form.baseUnitCode ? Number(form.conversionRate) : undefined,
        })
      }
      resetForm()
    } catch {
      // Surfaced through the mutation error state below the form.
    }
  }

  async function toggleActive(unit: UnitDto) {
    if (unit.activeYn === 'Y') {
      if (!await askConfirm({ message: t('Deactivate "{code}"? Existing items keep it, but it can no longer be chosen.', { code: unit.unitCode }), action: t('Deactivate unit'), danger: true })) return
      deactivateMutation.mutate(unit.unitId)
    } else {
      updateMutation.mutate({ unitId: unit.unitId, activeYn: 'Y' })
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending
  const saveError = createMutation.error ?? updateMutation.error
  const actionError = deactivateMutation.error ?? (editing ? null : updateMutation.error)

  return (
    <div style={{ display: 'grid', gridTemplateColumns: canManage ? '1fr 320px' : '1fr', gap: 24, alignItems: 'start' }}>
      <section>
        <label className="ui-inline-flex ui-small ui-form--spaced">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          {t('Show inactive units')}
        </label>
        {unitsQuery.isLoading && <LoadingState message={t('Loading units...')} />}
        {unitsQuery.isError && <p className="ui-danger">{errorMessage(unitsQuery.error, t('Failed to load units.'))}</p>}
        {units.length > 0 && (
          <table aria-label={t('Unit list')} data-width="full">
            <thead>
              <tr className="ui-thead-row">
                <th className="inv-cell-roomy">{t('Code')}</th>
                <th className="inv-cell-roomy">{t('Name')}</th>
                <th className="inv-cell-roomy">{t('Type')}</th>
                <th className="inv-cell-roomy">{t('Converts to')}</th>
                {canManage && <th className="inv-cell-roomy"><span className="sr-only">{t('Row actions')}</span></th>}
              </tr>
            </thead>
            <tbody>
              {units.map((unit) => (
                <tr
                  key={unit.unitId}
                  style={{
                    borderBottom: '1px solid var(--border)',
                    background: editing?.unitId === unit.unitId ? 'var(--accent-bg)' : undefined,
                  }}
                >
                  <td className="inv-cell-roomy"><code>{unit.unitCode}</code></td>
                  <td className="inv-cell-roomy">{unit.unitName}{unit.activeYn !== 'Y' && <span className="inspector-hint"> · {t('Inactive')}</span>}</td>
                  <td className="inv-cell-roomy">{nameOf('unitType', unit.unitType)}</td>
                  <td className="inv-cell-roomy">
                    {unit.baseUnitCode ? `1 ${unit.unitCode} = ${formatQty(unit.conversionRate)} ${unit.baseUnitCode}` : t('base unit')}
                  </td>
                  {canManage && (
                    <td className="inv-cell-roomy ui-nowrap">
                      <button type="button" onClick={() => startEdit(unit)}>
                        {t('Edit')}
                      </button>
                      <button type="button" onClick={() => toggleActive(unit)}>
                        {unit.activeYn === 'Y' ? t('Deactivate') : t('Reactivate')}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {actionError && (
          <p className="ui-danger ui-caption">{errorMessage(actionError, t('Failed to update unit.'))}</p>
        )}
      </section>

      {canManage && (
        <section className="ui-section">
          <h3 className="ui-mt0">{editing ? t('Edit {unitCode}', { unitCode: editing.unitCode }) : t('Add Unit')}</h3>
          <form onSubmit={(e) => void handleSubmit(e)} className="ui-stack">
            {!editing && (
              <div className="ui-pair ui-pair--short-first">
                <label className="ui-field">
                  <span>{t('Code *')}</span>
                  <input
                    value={form.unitCode}
                    onChange={(e) => setForm((f) => ({ ...f, unitCode: e.target.value }))}
                    placeholder={t('lb')}
                    required
                  />
                </label>
                <label className="ui-field">
                  <span>{t('Type *')}</span>
                  <input
                    list="unit-type-suggestions"
                    value={form.unitType}
                    onChange={(e) => setForm((f) => ({ ...f, unitType: e.target.value, baseUnitCode: '' }))}
                    required
                  />
                  <datalist id="unit-type-suggestions">
                    {UNIT_TYPES.map((type) => <option key={type} value={type} />)}
                  </datalist>
                </label>
              </div>
            )}
            <label className="ui-field">
              <span>{t('Name *')}</span>
              <input
                value={form.unitName}
                onChange={(e) => setForm((f) => ({ ...f, unitName: e.target.value }))}
                placeholder={t('Pound')}
                required
              />
            </label>
            {!editing && (
              <label className="ui-field">
                <span>{t('Base unit')}</span>
                <select
                  value={form.baseUnitCode}
                  onChange={(e) => setForm((f) => ({ ...f, baseUnitCode: e.target.value }))}
                >
                  <option value="">{t('None — this is the base unit')}</option>
                  {baseUnitsForType.map((unit) => (
                    <option key={unit.unitId} value={unit.unitCode}>{unit.unitCode} · {unit.unitName}</option>
                  ))}
                </select>
              </label>
            )}
            {(editing ? editing.baseUnitCode : form.baseUnitCode) && (
              <label className="ui-field">
                <span>
                  1 {form.unitCode || t('unit')} = ? {editing?.baseUnitCode ?? form.baseUnitCode} *
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.conversionRate}
                  onChange={(e) => setForm((f) => ({ ...f, conversionRate: e.target.value }))}
                  required
                />
              </label>
            )}
            <div className="ui-actions">
              <button type="submit" disabled={isPending}>
                {isPending ? t('Saving...') : editing ? t('Save') : t('Add')}
              </button>
              {editing && (
                <button type="button" onClick={resetForm} data-tone="ghost">
                  {t('Cancel')}
                </button>
              )}
            </div>
            {saveError && (
              <p className="ui-danger ui-caption ui-flush">{errorMessage(saveError, t('Failed to save unit.'))}</p>
            )}
          </form>
        </section>
      )}
    </div>
  )
}
