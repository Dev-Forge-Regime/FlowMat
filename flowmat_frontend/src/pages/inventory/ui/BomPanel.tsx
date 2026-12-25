import { showForm, showRow } from '../../../shared/ui/stackedForm'
import { dateLocale } from '../../../shared/lib/dateLocale'
import { useMemo, useState, type FormEvent, useRef } from 'react'
import {
  useBomActionMutation,
  useBomBuildableQuery,
  useBomLineMutations,
  useBomRequirementsQuery,
  useBomsQuery,
  useBuildableBomsQuery,
  useCreateBomMutation,
  type BomAction,
} from '../../../entities/bom/api/useBoms'
import type { BomDto, BomLineType, BuildableQuantityDto, ItemDto, UnitDto } from '../../../shared/types/api'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import {
  BOM_ACTION_LABELS, bomActions, groupByTarget, isEditable, overlappingApproved, periodLabel, replacementEndDay, scrapLabel,
  scrapRateFromPercent, substituteLabel, substituteTargets,
} from '../model/bomModel'
import { shortBy, usableByMaterial } from '../model/buildableModel'
import { BomRevisionCompare } from './BomRevisionCompare'
import { BomLineImport } from './BomLineImport'
import { BomCopyForm } from './BomCopyForm'
import { BomPeriodsPanel } from './BomPeriodsPanel'
import { BomWhereUsed } from './BomWhereUsed'
import { BomCostRollup } from './BomCostRollup'
import { BomExplosion } from './BomExplosion'
import { BomScrapPerformance } from './BomScrapPerformance'
import { hasSubAssemblies, subAssemblyIds } from '../model/bomExplosionModel'
import { LINE_TYPE_OPTIONS, lineSummary, lineTypeTag } from '../model/bomLineTypeModel'
import { ItemScanInput } from './ItemScanInput'
import { pickableItems } from '../model/itemStatusModel'
import { t } from '../../../shared/i18n/t'
import { StatusBadge } from '../../../shared/ui/StatusBadge'
import { askConfirm, askText } from '../../../shared/ui/ask'
import { EmptyState, LoadingState } from '../../../shared/ui/States'

/** What an approved BOM could make from usable stock now; empty for other revisions. */
function BuildableCell({ entry, itemLabel }: { entry: BuildableQuantityDto | undefined; itemLabel: Map<string, string> }) {
  if (!entry) return null
  if (entry.problem) {
    return <span className="ui-warning" title={entry.problem}>{t('can\'t tell')}</span>
  }
  if (entry.buildable == null) return null
  const limiting = entry.limitingItemId ? itemLabel.get(entry.limitingItemId) ?? entry.limitingItemId : null
  return (
    <span
      style={{ color: Number(entry.buildable) > 0 ? undefined : 'var(--danger)' }}
      title={limiting ? t('{limiting} runs out first', { limiting }) : undefined}
    >
      {t('can make {quantity}', { quantity: `${formatQty(entry.buildable)} ${entry.targetUnit}` })}
    </span>
  )
}

export function BomPanel({ projectId, items, units }: { projectId: string; items: ItemDto[]; units: UnitDto[] }) {
  const bomsQuery = useBomsQuery(projectId)
  const boms = useMemo(() => bomsQuery.data ?? [], [bomsQuery.data])
  const groups = useMemo(() => groupByTarget(boms), [boms])
  const subAssemblies = useMemo(() => subAssemblyIds(boms), [boms])
  const itemLabel = useMemo(() => new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`])), [items])
  const unitCodes = useMemo(() => units.filter((unit) => unit.activeYn === 'Y').map((unit) => unit.unitCode), [units])
  const unitCodeById = useMemo(() => new Map(units.map((unit) => [unit.unitId, unit.unitCode])), [units])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Stacked, the chosen BOM and the new-BOM form stand below the list (shared/ui/stackedForm.ts).
  const listRef = useRef<HTMLElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const selected = boms.find((bom) => bom.bomId === selectedId) ?? null
  const buildableQuery = useBuildableBomsQuery(projectId)
  const buildableById = useMemo(
    () => new Map((buildableQuery.data ?? []).map((entry) => [entry.bomId, entry])),
    [buildableQuery.data],
  )

  return (
    <div className="ui-split ui-split--side-380" data-list-form="899">
      <section ref={listRef}>
        <button type="button" data-stacked-only onClick={() => { setSelectedId(null); showForm(panelRef.current) }}>{t('New BOM')}</button>
        {bomsQuery.isLoading && <LoadingState message={t('Loading BOMs...')} />}
        {bomsQuery.isError && <p className="ui-danger">{errorMessage(bomsQuery.error, 'Failed to load BOMs.')}</p>}
        {!bomsQuery.isLoading && boms.length === 0 && (
          <EmptyState message={t('No BOMs yet. Create one for a product with the form.')} />
        )}
        {[...groups.entries()].map(([targetItemId, revisions]) => (
          <div key={targetItemId} className="ui-group">
            <h4 className="ui-mb6">{itemLabel.get(targetItemId) ?? targetItemId}</h4>
            <table aria-label={t('BOM revisions')} data-width="full">
              <tbody>
                {revisions.map((bom) => (
                  <tr
                    key={bom.bomId}
                    data-row={bom.bomId}
                    onClick={() => { setSelectedId(bom.bomId); showForm(panelRef.current) }}
                    className="ui-row ui-click"
                    style={{ background: bom.bomId === selectedId ? 'var(--accent-bg)' : undefined }}
                  >
                    <td className="ui-cell">
                      {/* The keyboard's way in; the press reaches the row, which opens it. */}
                      <button type="button" data-tone="link" aria-label={t('Open {number}', { number: `${bom.bomName} v${bom.bomVersion}` })}>
                        <code>v{bom.bomVersion}</code>
                      </button>
                      {(bom.effectiveFrom || bom.effectiveTo) && (
                        <span className="ui-tiny-dim"> {periodLabel(bom)}</span>
                      )}
                    </td>
                    <td className="ui-cell">{bom.bomName}</td>
                    <td className="ui-cell">
                      {formatQty(bom.baseQuantity)} {bom.baseUnit}
                    </td>
                    <td className="ui-cell">{lineSummary(bom.lines)}</td>
                    <td className="ui-cell ui-caption">
                      <BuildableCell entry={buildableById.get(bom.bomId)} itemLabel={itemLabel} />
                    </td>
                    <td className="ui-cell">
                      <StatusBadge kind="bom" status={bom.bomStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <BomWhereUsed projectId={projectId} items={items} onOpen={(id) => { setSelectedId(id); showForm(panelRef.current) }} />
        <BomCostRollup projectId={projectId} onOpen={(id) => { setSelectedId(id); showForm(panelRef.current) }} />
      </section>

      <section ref={panelRef} className="ui-panel">
        {selected && <button type="button" data-stacked-only onClick={() => showRow(listRef.current, selected.bomId)}>
          {t('Back to the list')}</button>}
        {selected ? (
          <BomDetail
            key={selected.bomId}
            projectId={projectId}
            bom={selected}
            revisions={(groups.get(selected.targetItemId) ?? []).filter((bom) => bom.bomId !== selected.bomId)}
            productsWithBom={new Set(groups.keys())}
            subAssemblies={subAssemblies}
            items={items}
            itemLabel={itemLabel}
            unitCodes={unitCodes}
            unitCodeById={unitCodeById}
            onClose={() => setSelectedId(null)}
            onRevisionCreated={setSelectedId}
          />
        ) : (
          <CreateBomForm
            projectId={projectId}
            items={items}
            unitCodes={unitCodes}
            unitCodeById={unitCodeById}
            existing={groups}
            onCreated={setSelectedId}
          />
        )}
      </section>
      <BomPeriodsPanel projectId={projectId} boms={boms} />
    </div>
  )
}

function CreateBomForm({
  projectId,
  items,
  unitCodes,
  unitCodeById,
  existing,
  onCreated,
}: {
  projectId: string
  items: ItemDto[]
  unitCodes: string[]
  unitCodeById: Map<string, string>
  existing: Map<string, BomDto[]>
  onCreated: (bomId: string) => void
}) {
  const createMutation = useCreateBomMutation(projectId)
  const [form, setForm] = useState({ targetItemId: '', bomName: '', baseQuantity: '1', baseUnit: unitCodes[0] ?? 'ea' })
  // A product with a BOM gets new revisions from that BOM instead of a second BOM.
  const candidates = pickableItems(items).filter((item) => !existing.has(item.itemId))

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    try {
      const created = await createMutation.mutateAsync({
        targetItemId: form.targetItemId,
        bomName: form.bomName.trim(),
        baseQuantity: Number(form.baseQuantity),
        baseUnit: form.baseUnit,
      })
      onCreated(created.bomId)
    } catch {
      // Shown below the form.
    }
  }

  return (
    <>
      <h3 className="ui-mt0">{t('New BOM')}</h3>
      <form onSubmit={(e) => void handleSubmit(e)} className="ui-stack">
        <label className="ui-field">
          <span>{t('Product *')}</span>
          <select
            value={form.targetItemId}
            onChange={(e) => {
              const unitId = items.find((item) => item.itemId === e.target.value)?.unitId
              const code = unitId ? unitCodeById.get(unitId) : undefined
              setForm((f) => ({ ...f, targetItemId: e.target.value, baseUnit: code ?? f.baseUnit }))
            }}
            required
          >
            <option value="" disabled>{t('Select the item this BOM produces')}</option>
            {candidates.map((item) => (
              <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>
            ))}
          </select>
        </label>
        <label className="ui-field">
          <span>{t('Name *')}</span>
          <input value={form.bomName} onChange={(e) => setForm((f) => ({ ...f, bomName: e.target.value }))} required />
        </label>
        <div className="ui-cols-100">
          <label className="ui-field">
            <span>{t('Makes *')}</span>
            <input
              type="number"
              min="0"
              step="any"
              value={form.baseQuantity}
              onChange={(e) => setForm((f) => ({ ...f, baseQuantity: e.target.value }))}
              required
            />
          </label>
          <label className="ui-field">
            <span>{t('Unit')}</span>
            <select value={form.baseUnit} onChange={(e) => setForm((f) => ({ ...f, baseUnit: e.target.value }))}>
              {unitCodes.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
        </div>
        <span className="ui-meta--tiny">
          {t('Material quantities are per this amount of product. Only drafts can be edited; approval freezes a revision.')}
        </span>
        <button type="submit" disabled={createMutation.isPending || !form.targetItemId}>
          {createMutation.isPending ? t('Creating...') : t('Create draft')}
        </button>
        {createMutation.isError && (
          <p className="ui-danger ui-caption ui-flush">{errorMessage(createMutation.error, 'Failed to create BOM.')}</p>
        )}
      </form>
    </>
  )
}

function BomDetail({
  projectId,
  bom,
  revisions,
  productsWithBom,
  subAssemblies,
  items,
  itemLabel,
  unitCodes,
  unitCodeById,
  onClose,
  onRevisionCreated,
}: {
  projectId: string
  bom: BomDto
  /** The product's other revisions, to compare with. */
  revisions: BomDto[]
  /** Products that already have a BOM, which a copy cannot go to. */
  productsWithBom: Set<string>
  /** Items with an approved BOM of their own; as materials they are sub-assemblies (docs/domain/multi-level-bom.md). */
  subAssemblies: Set<string>
  items: ItemDto[]
  itemLabel: Map<string, string>
  unitCodes: string[]
  unitCodeById: Map<string, string>
  onClose: () => void
  onRevisionCreated: (bomId: string) => void
}) {
  const { add, remove } = useBomLineMutations(projectId)
  const actionMutation = useBomActionMutation(projectId)
  const [endEarlier, setEndEarlier] = useState(false)
  const editable = isEditable(bom)
  const [line, setLine] = useState({
    childItemId: '', quantity: '', unit: unitCodes[0] ?? 'kg', lineType: 'material' as BomLineType, phantom: false, scrap: '',
    substituteFor: '', optional: false,
  })
  const [scrapError, setScrapError] = useState<string | null>(null)
  // Only a material with its own approved BOM can be a phantom (docs/domain/multi-level-bom.md P1).
  const canBePhantom = line.lineType === 'material' && subAssemblies.has(line.childItemId)
  // A plain material may stand in for one already on the BOM (ADR-032 decision 3).
  const targets = substituteTargets(bom.lines)
  const canBeSubstitute = line.lineType === 'material' && !(canBePhantom && line.phantom) && targets.length > 0
    && !line.optional
  const label = (itemId: string) => itemLabel.get(itemId) ?? itemId
  const [productionQty, setProductionQty] = useState(String(bom.baseQuantity))
  const requirementsQuery = useBomRequirementsQuery(bom.bomStatus === 'draft' ? null : bom.bomId, Number(productionQty))
  const buildableQuery = useBomBuildableQuery(projectId, bom.bomStatus === 'draft' ? null : bom.bomId)
  const buildable = buildableQuery.data
  const usable = useMemo(() => usableByMaterial(buildable), [buildable])

  async function handleAddLine(e: FormEvent) {
    e.preventDefault()
    // Only a material plans scrap (ADR-031 decision 3).
    const scrap = scrapRateFromPercent(line.lineType === 'material' ? line.scrap : '')
    setScrapError(scrap.ok ? null : scrap.error)
    if (!scrap.ok) return
    try {
      await add.mutateAsync({
        bomId: bom.bomId, childItemId: line.childItemId, quantity: Number(line.quantity), unit: line.unit, lineType: line.lineType,
        phantom: canBePhantom && line.phantom ? true : undefined, scrapRate: scrap.rate,
        substituteFor: canBeSubstitute && line.substituteFor ? line.substituteFor : undefined,
        optionalYn: line.lineType === 'material' && line.optional && !(canBeSubstitute && line.substituteFor) ? 'Y' : undefined,
      })
      setLine((l) => ({ ...l, childItemId: '', quantity: '', phantom: false, scrap: '', substituteFor: '', optional: false }))
    } catch {
      // Shown below.
    }
  }

  async function handleAction(action: BomAction) {
    let note: string | undefined
    if (action === 'reject') {
      const reason = await askText({ message: t('Why is this BOM rejected?'), action: t('Reject BOM'), danger: true })
      if (!reason) return
      note = reason
    }
    if (action === 'retire' && !await askConfirm({ message: t('Retire this revision? New production runs will no longer use it.'), action: t('Retire revision'), danger: true })) return
    try {
      const result = await actionMutation.mutateAsync({ bomId: bom.bomId, action, note,
        endEarlier: action === 'approve' && endDay !== null && endEarlier })
      if (action === 'revisions') onRevisionCreated(result.bomId)
    } catch {
      // Shown below.
    }
  }

  const error = add.error ?? remove.error ?? actionMutation.error
  // Approval keeps other approved revisions and refuses an overlap (docs/domain/multi-level-bom.md M1-M2).
  const overlaps = bom.bomStatus === 'draft' || bom.bomStatus === 'pending_approval' ? overlappingApproved(bom, revisions) : []
  // The replacement helper: approve and end those revisions the day before this one starts, when that fits (M4-M6).
  const endDay = bom.bomStatus === 'pending_approval' ? replacementEndDay(bom, overlaps) : null
  const revisionStatus = errorStatus(actionMutation.error)
  const revisionUnconfirmed = actionMutation.variables?.action === 'revisions' && Boolean(actionMutation.error)
    && !(revisionStatus != null && revisionStatus >= 400 && revisionStatus < 500)

  return (
    <>
      <div className="ui-baseline-split">
        <h3 className="ui-mt0">
          {bom.bomName} <code>v{bom.bomVersion}</code>
        </h3>
        <button type="button" onClick={onClose} data-tone="ghost" data-act="end">{t('New BOM')}</button>
      </div>
      <p className="ui-para ui-small">
        {t('Makes {quantity} of {item}', { quantity: `${formatQty(bom.baseQuantity)} ${bom.baseUnit}`, item: itemLabel.get(bom.targetItemId) ?? bom.targetItemId })} ·{' '}
        <StatusBadge kind="bom" status={bom.bomStatus} />
      </p>
      {bom.approvedBy && (
        <p className="ui-para ui-meta">
          {bom.approvedAt
          ? t('Approved by {name} on {date}', { name: bom.approvedBy, date: new Date(bom.approvedAt).toLocaleString(dateLocale()) })
          : t('Approved by {name}', { name: bom.approvedBy })}
        </p>
      )}
      {bom.note && <p className="ui-para ui-caption ui-dim8 ui-multiline">{bom.note}</p>}

      <table aria-label={t('BOM materials')} data-width="full" data-gap="below">
        <tbody>
          {bom.lines.length === 0 && (
            <tr><td className="ui-cell ui-meta--faint">{t('No materials yet.')}</td></tr>
          )}
          {bom.lines.map((l) => (
            <tr key={l.bomLineId} className="ui-row">
              <td className="ui-cell">
                {itemLabel.get(l.childItemId) ?? l.childItemId}
                {subAssemblies.has(l.childItemId) && !l.phantom && <span className="inspector-hint"> {t('· has its own BOM')}</span>}
                {l.phantom && <span className="inspector-hint"> {t('· phantom: its own BOM\'s materials are used')}</span>}
                {lineTypeTag(l.lineType) && <span className="inspector-hint"> · {lineTypeTag(l.lineType)}</span>}
                {scrapLabel(l.scrapRate) && <span className="inspector-hint"> · {scrapLabel(l.scrapRate)}</span>}
                {l.substituteFor && <span className="inspector-hint"> · {substituteLabel(l, bom.lines, label)}</span>}
                {l.optionalYn === 'Y' && <span className="inspector-hint"> {t('· optional, per work order')}</span>}
              </td>
              <td className="ui-cell ui-right">{formatQty(l.quantity)} {l.unit}</td>
              {editable && (
                <td className="ui-cell ui-cell--shrink">
                  <button
                    type="button"
                    onClick={() => remove.mutate({ bomId: bom.bomId, bomLineId: l.bomLineId })} data-act="tiny"
                    aria-label={t('Remove material')}
                  >
                    ✕
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {editable && (
        <form onSubmit={(e) => void handleAddLine(e)} className="ui-line-form">
          <ItemScanInput
            items={pickableItems(items).filter((item) => item.itemId !== bom.targetItemId)}
            style={{ gridColumn: '1 / -1', fontSize: 12 }}
            onPick={(item) => {
              const code = item.unitId ? unitCodeById.get(item.unitId) : undefined
              setLine((l) => ({ ...l, childItemId: item.itemId, unit: code ?? l.unit }))
            }}
          />
          <select
            aria-label={t('Line type')}
            value={line.lineType}
            onChange={(e) => setLine((l) => ({ ...l, lineType: e.target.value as BomLineType }))} data-span="row" data-size="caption"
          >
            {LINE_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
          </select>
          <select
            aria-label={t('Material')}
            value={line.childItemId}
            onChange={(e) => {
              // Default the unit to the material's own stock unit.
              const unitId = items.find((item) => item.itemId === e.target.value)?.unitId
              const code = unitId ? unitCodeById.get(unitId) : undefined
              setLine((l) => ({ ...l, childItemId: e.target.value, unit: code ?? l.unit }))
            }}
            required
          >
            <option value="" disabled>{t('Material')}</option>
            {pickableItems(items)
              .filter((item) => item.itemId !== bom.targetItemId)
              .map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
          </select>
          {canBePhantom && (
            <label className="ui-inline--caption" data-span="row">
              <input type="checkbox" checked={line.phantom} onChange={(e) => setLine((l) => ({ ...l, phantom: e.target.checked }))} />
              {t('Phantom: use its own BOM\'s materials instead of stocking it')}
            </label>
          )}
          {line.lineType === 'material' && !line.substituteFor && (
            <label className="ui-inline--caption" data-span="row">
              <input type="checkbox" checked={line.optional} onChange={(e) => setLine((l) => ({ ...l, optional: e.target.checked }))} />
              {t('Optional: planned only for work orders that pick it')}
            </label>
          )}
          {canBeSubstitute && (
            <select
              aria-label={t('Substitute for')}
              title={t('Approved in place of a material already on the BOM; the plan keeps using that material')}
              value={line.substituteFor}
              onChange={(e) => setLine((l) => ({ ...l, substituteFor: e.target.value }))} data-span="row" data-size="caption"
            >
              <option value="">{t('Main material (not a substitute)')}</option>
              {targets.map((target) => (
                <option key={target.bomLineId} value={target.bomLineId}>{t('Substitute for {item}', { item: label(target.childItemId) })}</option>
              ))}
            </select>
          )}
          <input
            type="number"
            min="0"
            step="any"
            placeholder={t('Qty')}
            aria-label={t('Material quantity')}
            value={line.quantity}
            onChange={(e) => setLine((l) => ({ ...l, quantity: e.target.value }))}
            required
          />
          <select aria-label={t('Material unit')} value={line.unit} onChange={(e) => setLine((l) => ({ ...l, unit: e.target.value }))}>
            {unitCodes.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
          <input
            type="number"
            min="0"
            max="100"
            step="any"
            placeholder={t('Scrap %')}
            aria-label={t('Scrap percent')}
            title={line.lineType === 'material'
              ? t('Planned scrap on top of the quantity, 0 to 100%')
              : t('Only a material line plans scrap')}
            value={line.lineType === 'material' ? line.scrap : ''}
            disabled={line.lineType !== 'material'}
            onChange={(e) => setLine((l) => ({ ...l, scrap: e.target.value }))}
          />
          <button type="submit" disabled={add.isPending}>{t('Add')}</button>
        </form>
      )}
      {editable && scrapError && <p role="alert" className="ui-danger ui-caption ui-para">{scrapError}</p>}
      {editable && <BomLineImport projectId={projectId} bomId={bom.bomId} />}

      {overlaps.length > 0 && (
        <p data-testid="bom-period-overlap" className="ui-warning ui-caption ui-para">
          {t('Its effective period ({period}) overlaps approved {others}. Approving does not retire them: end their period or retire them, and give this revision its own, before approving.', {
            period: periodLabel(bom), others: overlaps.map((other) => `v${other.bomVersion} (${periodLabel(other)})`).join(', '),
          })}
        </p>
      )}
      {endDay && (
        <label className="ui-inline--caption ui-para">
          <input type="checkbox" checked={endEarlier} onChange={(event) => setEndEarlier(event.target.checked)} />
          {t('End {versions} on {day} when approving', { versions: overlaps.map((other) => `v${other.bomVersion}`).join(', '), day: endDay })}
        </label>
      )}
      <div className="ui-wrap-row">
        {bomActions(bom.bomStatus).map((action) => (
          <button key={action} type="button" disabled={actionMutation.isPending} onClick={() => void handleAction(action)}>
            {t(BOM_ACTION_LABELS[action])}
          </button>
        ))}
      </div>
      {error && <p className="ui-feedback ui-danger">{errorMessage(error, 'The BOM change failed.')}</p>}
      {revisionUnconfirmed && (
        <p role="status" className="ui-feedback">
          {t('Revision creation is unconfirmed. Retry New revision on this source to recover the same revision.')}
        </p>
      )}

      {bom.bomStatus !== 'draft' && (
        <div className="ui-section--divided">
          {buildable && buildable.buildable != null && (
            <p className="ui-para ui-small" data-testid="bom-buildable">
              {t('Can make now:')}{' '}
              <strong style={{ color: Number(buildable.buildable) > 0 ? undefined : 'var(--danger)' }}>
                {formatQty(buildable.buildable)} {buildable.targetUnit}
              </strong>
              {buildable.limitingItemId && (
                <span className="ui-dim"> · {t('{item} runs out first', { item: itemLabel.get(buildable.limitingItemId) ?? buildable.limitingItemId })}</span>
              )}
              {Number(buildable.buildable) > 0 && (
                <button
                  type="button"
                  onClick={() => setProductionQty(String(buildable.buildable))} data-act="inline"
                  title={t('Work out the materials for this quantity')}
                >
                  {t('Use')}
                </button>
              )}
            </p>
          )}
          {buildableQuery.isError && (
            <p className="ui-danger ui-caption ui-para">
              {errorMessage(buildableQuery.error, 'Could not work out what the stock can make.')}
            </p>
          )}
          <label className="ui-inline ui-small">
            <span>{t('Materials needed to make')}</span>
            <input
              type="number"
              min="0"
              step="any"
              value={productionQty}
              onChange={(e) => setProductionQty(e.target.value)} data-width="short"
            />
          </label>
          {requirementsQuery.isError && (
            <p className="ui-danger ui-caption">{errorMessage(requirementsQuery.error, 'Could not calculate.')}</p>
          )}
          {requirementsQuery.data && (
            <table aria-label={t('Materials this would take')} data-width="full" data-gap="above">
              <tbody>
                {requirementsQuery.data.lines.map((r) => {
                  const have = usable.get(r.childItemId)
                  const short = shortBy(r.requiredItemQuantity, have)
                  return (
                    <tr key={r.bomLineId} className="ui-row">
                      <td className="ui-cell">
                        {itemLabel.get(r.childItemId) ?? r.childItemId}
                        {r.viaItemId && <span className="inspector-hint"> · {t('via {item}', { item: itemLabel.get(r.viaItemId) ?? r.viaItemId })}</span>}
                        {scrapLabel(r.scrapRate) && <span className="inspector-hint"> · {t('incl. {scrap}', { scrap: scrapLabel(r.scrapRate) })}</span>}
                        {(r.substitutes ?? []).map((s) => (
                          <span key={s.bomLineId} className="inspector-hint ui-block">
                            {t('or {item}', { item: `${label(s.childItemId)} ${formatQty(s.requiredItemQuantity)} ${s.itemUnit}` })}
                            {s.lineCost != null && ` (${t('cost {cost}', { cost: formatQty(s.lineCost) })})`}
                          </span>
                        ))}
                      </td>
                      <td className="ui-cell ui-right">
                        <strong>{formatQty(r.requiredItemQuantity)} {r.itemUnit}</strong>
                        {r.lineUnit !== r.itemUnit && (
                          <span className="ui-meta--faint"> ({formatQty(r.requiredQuantity)} {r.lineUnit})</span>
                        )}
                      </td>
                      <td className="ui-cell ui-right ui-caption">
                        {have !== undefined && (
                          <span style={{ color: short ? 'var(--danger)' : undefined, opacity: short ? 1 : 0.7 }}>
                            {t('{quantity} in stock', { quantity: formatQty(have) })}{short ? ` · ${t('{quantity} short', { quantity: formatQty(short) })}` : ''}
                          </span>
                        )}
                      </td>
                      <td className="ui-cell ui-right" style={{ opacity: r.lineCost == null ? 0.5 : 1 }}>
                        {r.lineCost == null ? t('no cost') : formatQty(r.lineCost)}
                      </td>
                    </tr>
                  )
                })}
                <tr>
                  <td className="ui-cell"><strong>{t('Material cost')}</strong></td>
                  <td className="ui-cell" />
                  <td className="ui-cell" />
                  <td className="ui-cell ui-right">
                    <strong>{formatQty(requirementsQuery.data.materialCost ?? 0)}</strong>
                    {requirementsQuery.data.costComplete === false && (
                      <span className="ui-block ui-tiny ui-warning">{t('some materials have no unit cost')}</span>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
          {(requirementsQuery.data?.optionals ?? []).length > 0 && (
            <table aria-label={t('Optional, per work order')} data-width="full" data-gap="above">
              <tbody>
                {(requirementsQuery.data?.optionals ?? []).map((optional) => (
                  <tr key={optional.bomLineId} className="ui-row">
                    <td className="ui-cell">
                      {label(optional.childItemId)}
                      <span className="inspector-hint"> {t('· optional, only for work orders that pick it')}</span>
                    </td>
                    <td className="ui-cell ui-right">
                      + {formatQty(optional.requiredItemQuantity)} {optional.itemUnit}
                      {optional.lineCost != null && ` ${t('(cost {lineCost})', { lineCost: formatQty(optional.lineCost) })}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(requirementsQuery.data?.outputs ?? []).length > 0 && (
            <table aria-label={t('Comes out of the batch')} data-width="full" data-gap="above">
              <tbody>
                {(requirementsQuery.data?.outputs ?? []).map((output) => (
                  <tr key={output.bomLineId} className="ui-row">
                    <td className="ui-cell">
                      {itemLabel.get(output.itemId) ?? output.itemId}
                      <span className="inspector-hint"> · {lineTypeTag(output.lineType)}</span>
                    </td>
                    <td className="ui-cell ui-right">{t('comes out {quantity}', { quantity: `${formatQty(output.itemQuantity)} ${output.itemUnit}` })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {bom.bomStatus === 'approved' && hasSubAssemblies(bom, subAssemblies) && Number(productionQty) > 0 && (
            <BomExplosion bomId={bom.bomId} quantity={Number(productionQty)} />
          )}
          {(bom.bomStatus === 'approved' || bom.bomStatus === 'retired') && (
            <BomScrapPerformance projectId={projectId} bomId={bom.bomId} itemLabel={itemLabel} />
          )}
        </div>
      )}
      <div className="ui-subsection">
        <BomCopyForm projectId={projectId} bom={bom} items={items} productsWithBom={productsWithBom} onCopied={onRevisionCreated} />
      </div>
      <BomRevisionCompare
        bom={bom}
        revisions={revisions}
        itemLabel={itemLabel}
        productUnit={(() => {
          const unitId = items.find((item) => item.itemId === bom.targetItemId)?.unitId
          return unitId ? unitCodeById.get(unitId) : undefined
        })()}
      />
    </>
  )
}
