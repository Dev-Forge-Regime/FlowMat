import { showDetail, showForm, showRow } from '../../../shared/ui/stackedForm'
import { IMPORT_GUIDE_PARAM, IMPORT_GUIDE_VALUE, importGuidePath } from '../../../features/import-guide/model/importGuide'
import { useEffect, useRef, useState, type FormEvent, type SetStateAction } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import './inventory.css'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useCreateItemMutation } from '../../../entities/catalog/api/useCreateItemMutation'
import { useDeleteItemMutation } from '../../../entities/catalog/api/useDeleteItemMutation'
import { useUpdateItemMutation } from '../../../entities/catalog/api/useUpdateItemMutation'
import { useUnitsQuery } from '../../../entities/catalog/api/useUnitsQuery'
import { useMyPermissionsQuery } from '../../../entities/auth/api/useMyPermissionsQuery'
import type { ItemDto } from '../../../shared/types/api'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { StockPanel } from './StockPanel'
import { CountPanel } from './CountPanel'
import { CountPlansPanel } from './CountPlansPanel'
import { CountHistory } from './CountHistory'
import { MovementsTab } from './MovementsTab'
import { UnitsPanel } from './UnitsPanel'
import { LotPanel } from './LotPanel'
import { BomPanel } from './BomPanel'
import { EquipmentPanel } from './EquipmentPanel'
import { LocationsPanel } from './LocationsPanel'
import { WarehouseTasksPanel } from './WarehouseTasksPanel'
import { PurchaseOrdersPanel } from './PurchaseOrdersPanel'
import { SuppliersPanel } from './SuppliersPanel'
import { QualityPanel } from './QualityPanel'
import { ItemCsvPanel } from './ItemCsvPanel'
import { ItemDetail } from './ItemDetail'
import { ItemInfoFields } from './ItemInfoFields'
import { EMPTY_ITEM_INFO, itemInfoForm, itemInfoPayload } from '../model/itemInfoModel'
import { EMPTY_ITEM_FILTER, duplicateCodes, filterItems, type ItemFilter } from '../model/listFilterModel'
import { StockAnalysisPanel } from './StockAnalysisPanel'
import { StockTransfersPanel } from './StockTransfersPanel'
import { StockValueTrend } from './StockValueTrend'
import { StockWastePanel } from './StockWastePanel'
import { WorkInstructionsPanel } from './WorkInstructionsPanel'
import { nameOf, t } from '../../../shared/i18n/t'
import { PageHeader } from '../../../shared/ui/PageHeader'
import { RowMenu } from '../../../shared/ui/RowMenu'
import { EmptyState, ErrorState, LoadingState } from '../../../shared/ui/States'
import { StatusBadge } from '../../../shared/ui/StatusBadge'
import { ITEM_STATUSES, ITEM_TYPE_SUGGESTIONS, RESOURCE_CATEGORIES, itemTypeCode } from '../model/itemOptions'
import { askConfirm } from '../../../shared/ui/ask'
import { useFirstRows } from '../../../shared/ui/firstRows'
import { MoreDrawn } from '../../../shared/ui/MoreDrawn'
import { FilterChips } from '../../../shared/ui/FilterChips'

/** The tabs, gathered by kind of work (docs/design/ui-direction.md). */
const TAB_GROUPS = [
  { label: 'Master data', tabs: ['items', 'boms', 'units', 'instructions'] },
  { label: 'On hand', tabs: ['stock', 'lots', 'movements', 'locations'] },
  { label: 'Counting', tabs: ['count', 'count-plans'] },
  { label: 'Buying and moving', tabs: ['purchasing', 'tasks'] },
  { label: 'Quality and equipment', tabs: ['quality', 'equipment'] },
  { label: 'Reports', tabs: ['analysis'] },
] as const
const TABS = TAB_GROUPS.flatMap((group) => group.tabs)
type Tab = (typeof TABS)[number]
const TAB_LABELS: Record<Tab, string> = {
  items: 'Items',
  stock: 'Stock',
  tasks: 'Tasks',
  purchasing: 'Purchasing',
  count: 'Count',
  'count-plans': 'Count plans',
  movements: 'Movements',
  analysis: 'Analysis',
  lots: 'LOTs',
  quality: 'Quality',
  boms: 'BOMs',
  instructions: 'Instructions',
  units: 'Units',
  equipment: 'Equipment',
  locations: 'Locations',
}


export function InventoryRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [itemFilter, setItemFilter] = useState<ItemFilter>(EMPTY_ITEM_FILTER)
  const requestedTab = searchParams.get('tab')
  // Came from a flow's Start here guide: offer the way back, and keep it while the tabs change.
  const fromWorkflow = searchParams.get('from')
  // Came from the import guide (items → BOM → stock): the same, back to the guide.
  const fromGuide = searchParams.get(IMPORT_GUIDE_PARAM) === IMPORT_GUIDE_VALUE
  const tab: Tab = (TABS as readonly string[]).includes(requestedTab ?? '') ? (requestedTab as Tab) : 'items'
  const itemsQuery = useItemsQuery(projectId)
  const items = itemsQuery.data ?? []
  // Include inactive units so items that still reference one keep a readable label.
  const units = useUnitsQuery(true).data ?? []
  const unitLabel = new Map(units.map((unit) => [unit.unitId, unit.unitCode]))
  const unitOf = (item: ItemDto | undefined) => (item?.unitId ? unitLabel.get(item.unitId) ?? '' : '')
  const canManageMasterData = useMyPermissionsQuery().data?.canManageMasterData ?? false
  const shownItems = filterItems(items, itemFilter)
  // One just added leads, so that it is seen in a list drawn only in part.
  const [addedId, setAddedId] = useState<string | null>(null)
  const added = shownItems.find((item) => item.itemId === addedId)
  const drawn = useFirstRows(added ? [added, ...shownItems.filter((item) => item !== added)] : shownItems)

  const createMutation = useCreateItemMutation()
  const updateMutation = useUpdateItemMutation()
  const deleteMutation = useDeleteItemMutation(projectId)

  const [editingItem, setEditingItem] = useState<ItemDto | null>(null)
  const [detailItemId, setDetailItemId] = useState<string | null>(null)
  // Derived after the state it reads: a callback in .find runs at once, so declaration order matters here.
  const detailItem = items.find((item) => item.itemId === detailItemId) ?? null
  // The form and an item's details can be out of sight when a row is chosen (shared/ui/stackedForm.ts).
  const formRef = useRef<HTMLElement>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLDivElement>(null)
  const wantedDetail = useRef<string | null>(null)
  const shownDetailId = detailItem?.itemId
  useEffect(() => {
    if (!shownDetailId || wantedDetail.current !== shownDetailId) return
    wantedDetail.current = null
    showDetail(detailRef.current)
  }, [shownDetailId])
  const EMPTY_ITEM_FORM = {
    itemCode: '',
    itemName: '',
    // As it is shown and typed; the code goes to the server when the item is saved.
    itemType: nameOf('itemType', 'generic'),
    resourceCategory: 'material',
    unitId: '',
    itemStatus: 'active',
    lotManageYn: false,
    lotReleaseRequiredYn: false,
    safetyStockQty: '',
    leadTimeDays: '',
    unitCost: '',
    purchaseUnit: '',
    purchaseUnitQty: '',
    details: EMPTY_ITEM_INFO,
  }
  const [form, updateForm] = useState(EMPTY_ITEM_FORM)
  const formRevision = useRef(0)

  function setForm(next: SetStateAction<typeof EMPTY_ITEM_FORM>) {
    formRevision.current += 1
    updateForm(next)
  }

  function openDetails(itemId: string) {
    // Already open: it will not be drawn again, so go to it now.
    if (itemId === detailItemId) showDetail(detailRef.current)
    else wantedDetail.current = itemId
    setDetailItemId(itemId)
  }

  /** The unit chosen last stays for the next item: a list of them is mostly in one unit. */
  const lastUnitId = useRef('')

  function resetForm() {
    setForm({ ...EMPTY_ITEM_FORM, unitId: lastUnitId.current })
    setEditingItem(null)
    createMutation.reset()
    updateMutation.reset()
  }

  function startEdit(item: ItemDto) {
    setEditingItem(item)
    setForm({
      itemCode: item.itemCode,
      itemName: item.itemName,
      itemType: nameOf('itemType', item.itemType ?? 'generic'),
      resourceCategory: item.resourceCategory ?? 'material',
      unitId: item.unitId ?? '',
      itemStatus: item.itemStatus,
      lotManageYn: item.lotManageYn === 'Y',
      lotReleaseRequiredYn: item.lotReleaseRequiredYn === 'Y',
      safetyStockQty: item.safetyStockQty ? String(item.safetyStockQty) : '',
      leadTimeDays: item.leadTimeDays != null ? String(item.leadTimeDays) : '',
      unitCost: item.unitCost ? String(item.unitCost) : '',
      purchaseUnit: item.purchaseUnit ?? '',
      purchaseUnitQty: item.purchaseUnitQty != null ? String(item.purchaseUnitQty) : '',
      details: itemInfoForm(item.details),
    })
  }

  /** Blank safety stock or unit cost means "none" (0 when editing); blank lead time is left out. */
  function reorderFields(creating: boolean) {
    const safety = form.safetyStockQty.trim()
    const lead = form.leadTimeDays.trim()
    const cost = form.unitCost.trim()
    const packUnit = form.purchaseUnit.trim()
    const packQty = form.purchaseUnitQty.trim()
    return {
      safetyStockQty: safety ? Number(safety) : creating ? undefined : 0,
      leadTimeDays: lead ? Number(lead) : undefined,
      unitCost: cost ? Number(cost) : creating ? undefined : 0,
      // Empty when editing goes back to buying in the stock unit.
      purchaseUnit: packUnit || (creating ? undefined : ''),
      purchaseUnitQty: packUnit && packQty ? Number(packQty) : undefined,
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const submittedRevision = formRevision.current
    try {
      if (editingItem) {
        await updateMutation.mutateAsync({
          itemId: editingItem.itemId,
          projectId,
          itemName: form.itemName,
          itemType: itemTypeCode(form.itemType) || undefined,
          resourceCategory: form.resourceCategory,
          unitId: form.unitId,
          itemStatus: form.itemStatus,
          lotManageYn: form.lotManageYn ? 'Y' : 'N',
          lotReleaseRequiredYn: form.lotManageYn && form.lotReleaseRequiredYn ? 'Y' : 'N',
          itemCode: form.itemCode.trim(),
          ...reorderFields(false),
          details: itemInfoPayload(form.details),
        })
      } else {
        const made = await createMutation.mutateAsync({
          projectId,
          itemCode: form.itemCode,
          itemName: form.itemName,
          itemType: itemTypeCode(form.itemType) || undefined,
          resourceCategory: form.resourceCategory,
          unitId: form.unitId,
          itemStatus: form.itemStatus,
          lotManageYn: form.lotManageYn ? 'Y' : 'N',
          lotReleaseRequiredYn: form.lotManageYn && form.lotReleaseRequiredYn ? 'Y' : 'N',
          ...reorderFields(true),
          details: itemInfoPayload(form.details),
        })
        lastUnitId.current = form.unitId
        setAddedId(made.itemId)
      }
      if (formRevision.current === submittedRevision) resetForm()
    } catch {
      // Surfaced through the mutation error state below the form.
    }
  }

  async function handleDelete(itemId: string) {
    if (!await askConfirm({ message: t('Delete this item?'), action: t('Delete'), danger: true })) return
    deleteMutation.mutate(itemId, {
      onSuccess: () => {
        if (editingItem?.itemId === itemId) resetForm()
      },
    })
  }

  const isPending = createMutation.isPending || updateMutation.isPending

  return (
    <main className="inventory-route app-page">
      {fromWorkflow && (
        <>
          <Link to={`/projects/${encodeURIComponent(projectId)}/workflows/${encodeURIComponent(fromWorkflow)}`} className="ui-back-link">{t('Back to the flow')}</Link>
          <span className="ui-crumb-sep">·</span>
        </>
      )}
      {fromGuide && (
        <>
          <Link to={importGuidePath(projectId)} className="ui-back-link">{t('Back to the import guide')}</Link>
          <span className="ui-crumb-sep">·</span>
        </>
      )}
      <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
      <PageHeader title={t('Inventory')} />

      {/* The tabs wrap rather than widen the page past the screen (a phone, or a narrow window). */}
      <div role="tablist" className="inv-tabs">
        {TAB_GROUPS.map((group) => (
          // The group's name is drawn by CSS: it labels the tabs for the eye without being one more text on the screen.
          <div key={group.label} role="presentation" className="inv-tabs__group" data-label={t(group.label)}>
            {group.tabs.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={tab === name}
                className="inv-tab"
                onClick={() => setSearchParams({ ...(name === 'items' ? {} : { tab: name }), ...(fromWorkflow ? { from: fromWorkflow } : {}),
                  ...(fromGuide ? { [IMPORT_GUIDE_PARAM]: IMPORT_GUIDE_VALUE } : {}) },
                  { replace: true })}
              >
                {name === 'items' ? t('Items ({count})', { count: items.length }) : t(TAB_LABELS[name])}
              </button>
            ))}
          </div>
        ))}
      </div>

      {tab === 'stock' && <StockPanel projectId={projectId} items={items} unitOf={unitOf} />}
      {tab === 'tasks' && <WarehouseTasksPanel projectId={projectId} items={items} />}
      {tab === 'purchasing' && <>
        <PurchaseOrdersPanel projectId={projectId} items={items} />
        <SuppliersPanel projectId={projectId} items={items} />
      </>}
      {tab === 'count' && (
        <>
          <CountPanel projectId={projectId} items={items} />
          <CountHistory projectId={projectId} />
        </>
      )}
      {tab === 'count-plans' && <CountPlansPanel key={projectId} projectId={projectId} items={items} />}
      {tab === 'movements' && <MovementsTab projectId={projectId} items={items} />}
      {tab === 'analysis' && (
        <>
          <StockValueTrend projectId={projectId} />
          <StockWastePanel projectId={projectId} />
          <StockTransfersPanel projectId={projectId} />
          <StockAnalysisPanel projectId={projectId} />
        </>
      )}
      {tab === 'lots' && <LotPanel projectId={projectId} items={items} />}
      {tab === 'quality' && <QualityPanel projectId={projectId} items={items} />}
      {tab === 'boms' && <BomPanel projectId={projectId} items={items} units={units} />}
      {tab === 'instructions' && <WorkInstructionsPanel projectId={projectId} items={items} />}
      {tab === 'units' && <UnitsPanel canManage={canManageMasterData} />}
      {tab === 'equipment' && <EquipmentPanel projectId={projectId} />}
      {tab === 'locations' && <LocationsPanel projectId={projectId} />}

      {tab === 'items' && (
      <div className="ui-split ui-split--side-340" data-list-form="899">
        <section className="ui-field--shrink">
          <button type="button" data-stacked-only onClick={() => { resetForm(); showForm(formRef.current) }}>{t('Add Item')}</button>
          <ItemCsvPanel projectId={projectId} items={items} units={units} />
          {itemsQuery.isLoading && <LoadingState message={t('Loading items...')} />}
          {itemsQuery.isError && <ErrorState message={t('Failed to load items.')} onRetry={() => void itemsQuery.refetch()} />}
          {deleteMutation.isError && (
            <p role="alert" className="ui-danger ui-small">
              {errorMessage(deleteMutation.error, t('The item could not be deleted.'))}
            </p>
          )}
          {!itemsQuery.isLoading && items.length === 0 && (
            <EmptyState message={t('No items found. Add one with the form.')} />
          )}
          {duplicateCodes(items).length > 0 && (
            <p role="note" className="ui-warning ui-caption ui-para">
              {t('Some codes are used by more than one item: {codes}. Edit one of them to give it a code of its own; imports cannot tell them apart.',
                { codes: duplicateCodes(items).map((duplicate) => `${duplicate.code} (${duplicate.count})`).join(', ') })}
            </p>
          )}
          {items.some((item) => !item.unitId) && (
            <p role="note" className="ui-warning ui-caption ui-para">
              {t('{count} item(s) have no unit, so amounts of them are not converted: 500 g counts as 500. Edit each to choose one; stock already entered is then read in that unit.',
                { count: items.filter((item) => !item.unitId).length })}{' '}
              {!itemFilter.noUnitOnly && (
                <button type="button" data-act="tiny" onClick={() => setItemFilter({ ...EMPTY_ITEM_FILTER, noUnitOnly: true })}>{t('Show them')}</button>
              )}
            </p>
          )}
          {items.length > 0 && (
            <div role="search" aria-label={t('Filter items')} className="ui-wrap-row ui-mb2 ui-caption">
              <input
                value={itemFilter.text}
                onChange={(e) => setItemFilter((f) => ({ ...f, text: e.target.value }))}
                placeholder={t('code, name, type, group, barcode or SKU')}
                aria-label={t('Search items')}
              />
              <select value={itemFilter.status} onChange={(e) => setItemFilter((f) => ({ ...f, status: e.target.value }))} aria-label={t('Item status')}>
                <option value="">{t('any status')}</option>
                {ITEM_STATUSES.map((status) => <option key={status} value={status}>{nameOf('itemStatus', status)}</option>)}
              </select>
              <label className="ui-inline-flex">
                <input
                  type="checkbox"
                  checked={itemFilter.lotTrackedOnly}
                  onChange={(e) => setItemFilter((f) => ({ ...f, lotTrackedOnly: e.target.checked }))}
                />
                {t('LOT-tracked only')}
              </label>
              {shownItems.length !== items.length && (
                <span className="inspector-hint">
                  {t('{shown} of {total}', { shown: shownItems.length, total: items.length })}{' '}
                  <button type="button" data-act="tiny" onClick={() => setItemFilter(EMPTY_ITEM_FILTER)}>{t('Clear')}</button>
                </span>
              )}
              <FilterChips chips={[
                ...(itemFilter.text.trim() ? [{ key: 'text', label: t('Search: {text}', { text: itemFilter.text.trim() }),
                  remove: () => setItemFilter((f) => ({ ...f, text: '' })) }] : []),
                ...(itemFilter.status ? [{ key: 'status', label: t('Status: {value}', { value: nameOf('itemStatus', itemFilter.status) }),
                  remove: () => setItemFilter((f) => ({ ...f, status: '' })) }] : []),
                ...(itemFilter.lotTrackedOnly ? [{ key: 'lot', label: t('LOT-tracked only'),
                  remove: () => setItemFilter((f) => ({ ...f, lotTrackedOnly: false })) }] : []),
                ...(itemFilter.noUnitOnly ? [{ key: 'unit', label: t('Items without a unit'),
                  remove: () => setItemFilter((f) => ({ ...f, noUnitOnly: false })) }] : []),
              ]} />
            </div>
          )}
          {detailItem && (
            <div ref={detailRef}>
            <ItemDetail
              key={detailItem.itemId}
              projectId={projectId}
              item={detailItem}
              unit={unitOf(detailItem)}
              onEdit={() => { startEdit(detailItem); showForm(formRef.current) }}
              onClose={() => { setDetailItemId(null); showRow(tableRef.current, detailItem.itemId) }}
            />
            </div>
          )}
          {items.length > 0 && shownItems.length === 0 && (
            <EmptyState message={t('No items match the filter.')}>
              <button type="button" onClick={() => setItemFilter(EMPTY_ITEM_FILTER)}>{t('Clear the filter')}</button>
            </EmptyState>
          )}
          {!(items.length > 0 && shownItems.length === 0) && <div ref={tableRef} className="ui-scroll-x inv-item-table">
            <table aria-label={t('Item list')} data-width="full" data-density="cozy">
              <thead>
                <tr className="ui-thead-row">
                  <th>{t('Code')}</th>
                  <th>{t('Name')}</th>
                  <th>{t('Category')}</th>
                  <th>{t('Unit')}</th>
                  <th>{t('LOT')}</th>
                  <th>{t('Status')}</th>
                  <th><span className="sr-only">{t('Row actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {drawn.rows.map((item) => (
                  <tr
                    key={item.itemId}
                    data-row={item.itemId}
                    style={{
                      borderBottom: '1px solid var(--border)',
                      background: editingItem?.itemId === item.itemId ? 'var(--accent-bg)' : undefined,
                    }}
                  >
                    <td><code>{item.itemCode}</code></td>
                    <td>
                      {item.itemName}
                      {item.details?.itemGroup && <span className="inspector-hint"> · {item.details.itemGroup}</span>}
                    </td>
                    <td>{item.resourceCategory ? nameOf('category', item.resourceCategory) : '-'}</td>
                    <td>
                      {item.unitId ? unitLabel.get(item.unitId) ?? item.unitId : '-'}
                    </td>
                    <td>{item.lotManageYn === 'Y' ? t('tracked') : '-'}</td>
                    <td><StatusBadge kind="item" status={item.itemStatus} /></td>
                    <td className="ui-nowrap-text">
                      <button type="button" onClick={() => openDetails(item.itemId)} data-act="gap">
                        {t('Details')}
                      </button>
                      <RowMenu name={item.itemCode} actions={[
                        { label: t('Edit'), onSelect: () => { startEdit(item); showForm(formRef.current) } },
                        { label: t('Delete'), onSelect: () => void handleDelete(item.itemId), danger: true },
                      ]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
          <MoreDrawn list={drawn} />
        </section>

        <section ref={formRef} className="ui-panel">
          <h2 className="ui-as-h3 ui-mt0">{editingItem ? t('Edit Item') : t('Add Item')}</h2>
          <form onSubmit={(e) => void handleSubmit(e)} className="ui-stack">
            <label className="ui-field">
              <span>{t('Code *')}</span>
              <input
                value={form.itemCode}
                onChange={(e) => setForm((f) => ({ ...f, itemCode: e.target.value }))}
                placeholder={t('e.g. MAT-001')}
                required
              />
            </label>
            <label className="ui-field">
              <span>{t('Name *')}</span>
              <input value={form.itemName} onChange={(e) => setForm((f) => ({ ...f, itemName: e.target.value }))} required />
            </label>
            <label className="ui-field">
              <span>{t('Unit *')}</span>
              <select value={form.unitId} required={!editingItem} onChange={(e) => setForm((f) => ({ ...f, unitId: e.target.value }))}>
                {/* An item from before the unit was asked for can still be changed without one. */}
                <option value="" disabled={!editingItem}>{editingItem ? t('None') : t('Choose a unit')}</option>
                {units
                  .filter((unit) => unit.activeYn === 'Y' || unit.unitId === form.unitId)
                  .map((unit) => (
                    <option key={unit.unitId} value={unit.unitId}>
                      {unit.unitCode} · {nameOf('unit', unit.unitName)} ({nameOf('unitType', unit.unitType)})
                    </option>
                  ))}
              </select>
            </label>
            <label className="ui-field">
              <span>{t('Type')}</span>
              <input
                list="item-type-suggestions"
                value={form.itemType}
                onChange={(e) => setForm((f) => ({ ...f, itemType: e.target.value }))}
              />
              <datalist id="item-type-suggestions">
                {ITEM_TYPE_SUGGESTIONS.map((type) => <option key={type} value={nameOf('itemType', type)} />)}
              </datalist>
            </label>
            <label className="ui-field">
              <span>{t('Category')}</span>
              <select value={form.resourceCategory} onChange={(e) => setForm((f) => ({ ...f, resourceCategory: e.target.value }))}>
                {RESOURCE_CATEGORIES.map((category) => <option key={category} value={category}>{nameOf('category', category)}</option>)}
              </select>
            </label>
            <label className="ui-field">
              <span>{t('Status')}</span>
              <select value={form.itemStatus} onChange={(e) => setForm((f) => ({ ...f, itemStatus: e.target.value }))}>
                {ITEM_STATUSES.map((status) => <option key={status} value={status}>{nameOf('itemStatus', status)}</option>)}
              </select>
            </label>
            <label className="ui-inline">
              <input
                type="checkbox"
                checked={form.lotManageYn}
                onChange={(e) => setForm((f) => ({ ...f, lotManageYn: e.target.checked }))}
              />
              <span>{t('Track stock per LOT')}</span>
            </label>
            {form.lotManageYn && (
              <label className="ui-inline">
                <input
                  type="checkbox"
                  checked={form.lotReleaseRequiredYn}
                  onChange={(e) => setForm((f) => ({ ...f, lotReleaseRequiredYn: e.target.checked }))}
                />
                <span>{t('Hold new LOTs until their receipt checks pass')}</span>
              </label>
            )}
            {/* minWidth 0: side by side, the inputs' own width would otherwise push the whole form past its column. */}
            <div className="ui-cols-2 ui-cols-2--fit">
              <label className="ui-field ui-field--shrink">
                <span>{t('Safety stock')}</span>
                <input
                  inputMode="decimal"
                  value={form.safetyStockQty}
                  placeholder={t('not watched')} data-width="fill"
                  onChange={(e) => setForm((f) => ({ ...f, safetyStockQty: e.target.value }))}
                />
              </label>
              <label className="ui-field ui-field--shrink">
                <span>{t('Lead time (days)')}</span>
                <input
                  inputMode="numeric" data-width="fill"
                  value={form.leadTimeDays}
                  onChange={(e) => setForm((f) => ({ ...f, leadTimeDays: e.target.value }))}
                />
              </label>
            </div>
            <label className="ui-field">
              <span>{t('Unit cost')}</span>
              <input
                inputMode="decimal"
                value={form.unitCost}
                placeholder={t('per unit of this item')}
                onChange={(e) => setForm((f) => ({ ...f, unitCost: e.target.value }))}
              />
            </label>
            <div className="ui-cols-2 ui-cols-2--fit">
              <label className="ui-field ui-field--shrink">
                <span>{t('Bought in')}</span>
                <input
                  value={form.purchaseUnit}
                  maxLength={20}
                  placeholder={t('stock unit')} data-width="fill"
                  onChange={(e) => setForm((f) => ({ ...f, purchaseUnit: e.target.value }))}
                />
              </label>
              <label className="ui-field ui-field--shrink">
                <span>{t('Units per {unit}', { unit: form.purchaseUnit.trim() || t('pack') })}</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.purchaseUnitQty}
                  disabled={!form.purchaseUnit.trim()}
                  placeholder="1" data-width="fill"
                  onChange={(e) => setForm((f) => ({ ...f, purchaseUnitQty: e.target.value }))}
                />
              </label>
            </div>
            <ItemInfoFields value={form.details} onChange={(details) => setForm((f) => ({ ...f, details }))} />
            <div className="ui-actions inv-item-submit">
              <button type="submit" disabled={isPending}>
                {isPending ? t('Saving...') : editingItem ? t('Save') : t('Add')}
              </button>
              {editingItem && (
                <button type="button" onClick={resetForm} data-tone="ghost">
                  {t('Cancel')}
                </button>
              )}
            </div>
            {(createMutation.isError || updateMutation.isError) && (
              <p className="ui-danger ui-caption ui-flush">
                {errorMessage(createMutation.error ?? updateMutation.error, 'Failed to save item.')}
              </p>
            )}
          </form>
        </section>
      </div>
      )}
    </main>
  )
}
