import { dateLocale } from '../../../shared/lib/dateLocale'
import { useMemo, useState, type FormEvent } from 'react'
import {
  useInventoryTotalsQuery, useItemStockQuery, useStockPages, useStockRecordQuery,
} from '../../../entities/inventory/api/useInventoriesQuery'
import { useCreateInventoryMutation } from '../../../entities/inventory/api/useCreateInventoryMutation'
import { useUpdateInventoryMutation } from '../../../entities/inventory/api/useUpdateInventoryMutation'
import { useDeleteInventoryMutation } from '../../../entities/inventory/api/useDeleteInventoryMutation'
import { useInventoryTransactionsQuery } from '../../../entities/inventory/api/useInventoryTransactionsQuery'
import { useItemLotsQuery, useQuarantineMutation } from '../../../entities/inventory/api/useLots'
import { useReverseTransactionMutation } from '../../../entities/inventory/api/useStockMovements'
import { ledgerNote } from '../model/ledgerNote'
import { canReverse, reversedIds } from '../model/stockModel'
import { StockMovementForm } from './StockMovementForm'
import { LOCATION_OPTIONS_ID, LocationOptions } from './LocationOptions'
import { useStorageLocationsQuery } from '../../../entities/inventory/api/useStorageLocations'
import { conditionWarning } from '../model/storageConditionModel'
import { StockAlerts } from './StockAlerts'
import { ReorderList } from './ReorderList'
import { StockImportPanel } from './StockImportPanel'
import { FefoIssuePanel } from './FefoIssuePanel'
import { OpenOrderNeeds } from './OpenOrderNeeds'
import { ReceivedLotChecks } from './ReceivedLotChecks'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { InventoryDto, ItemDto } from '../../../shared/types/api'
import { ItemScanInput } from './ItemScanInput'
import { pickableItems } from '../model/itemStatusModel'
import { earlierToIssue } from '../model/fefoModel'
import { nameOf, t } from '../../../shared/i18n/t'
import { RowMenu } from '../../../shared/ui/RowMenu'
import { StatusBadge } from '../../../shared/ui/StatusBadge'
import { askConfirm, askText } from '../../../shared/ui/ask'
import { EmptyState, LoadingState } from '../../../shared/ui/States'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'

// Quarantine is not a free-form status: it goes through a quarantine / release movement (whole LOT when there is one).
const INVENTORY_STATUSES = ['available', 'hold']

interface StockForm {
  itemId: string
  lotId: string
  quantity: string
  reservedQuantity: string
  location: string
  inventoryStatus: string
  minThreshold: string
  maxThreshold: string
}

const EMPTY_FORM: StockForm = {
  itemId: '',
  lotId: '',
  quantity: '',
  reservedQuantity: '0',
  location: '',
  inventoryStatus: 'available',
  minThreshold: '',
  maxThreshold: '',
}

const LEVEL_BADGE: Record<string, { label: string; tone: string } | undefined> = {
  low: { label: 'Low', tone: 'bad' },
  over: { label: 'Over', tone: 'warn' },
}

function signed(value: number): string {
  const n = Number(value)
  return n > 0 ? `+${formatQty(n)}` : formatQty(n)
}

export function StockPanel({ projectId, items, unitOf }: {
  projectId: string
  items: ItemDto[]
  /** The code of an item's unit; empty for an item without one. */
  unitOf(item: ItemDto | undefined): string
}) {
  const [itemId, setItemId] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const search = useSearchText()
  const inventoriesQuery = useStockPages(projectId, { itemId, low: lowOnly, q: search.text })
  const totals = useInventoryTotalsQuery(projectId).data
  const createMutation = useCreateInventoryMutation(projectId)
  const updateMutation = useUpdateInventoryMutation(projectId)
  const deleteMutation = useDeleteInventoryMutation(projectId)

  const [editing, setEditing] = useState<InventoryDto | null>(null)
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  const [form, setForm] = useState<StockForm>(EMPTY_FORM)
  // The LOT stock was just added for, so its receipt checks can be recorded right away.
  const [received, setReceived] = useState<{ lotId: string; lotNo: string; itemId: string } | null>(null)
  // A record just added, when the list is too long to end with it.
  const [added, setAdded] = useState<InventoryDto | null>(null)
  const transactionsQuery = useInventoryTransactionsQuery(historyFor)

  const inventories = inventoriesQuery.data?.pages.flatMap((page) => page.items) ?? []
  const narrowed = Boolean(itemId || lowOnly || search.text)
  const itemLabel = useMemo(
    () => new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`])),
    [items],
  )
  const unitByItem = new Map(items.map((item) => [item.itemId, unitOf(item)]))
  const withUnit = (quantity: string, itemId: string | undefined) => `${quantity} ${unitByItem.get(itemId ?? '') ?? ''}`.trim()
  // Read by itself: an alert opens a record that need not be on the pages loaded.
  const historyInventory = useStockRecordQuery(projectId, historyFor, inventories.find((inv) => inv.inventoryId === historyFor)).data
  const historyStock = useItemStockQuery(projectId, historyInventory?.itemId ?? '').data ?? []
  const receivedStock = useItemStockQuery(projectId, received?.itemId ?? '').data ?? []

  function resetForm() {
    setForm(EMPTY_FORM)
    setEditing(null)
    createMutation.reset()
    updateMutation.reset()
  }

  function startEdit(inventory: InventoryDto) {
    setEditing(inventory)
    setForm({
      itemId: inventory.itemId,
      lotId: inventory.lotId ?? '',
      quantity: String(inventory.quantity),
      reservedQuantity: String(inventory.reservedQuantity ?? 0),
      location: inventory.location ?? '',
      inventoryStatus: inventory.inventoryStatus,
      minThreshold: inventory.minThreshold ? String(inventory.minThreshold) : '',
      maxThreshold: inventory.maxThreshold !== null ? String(inventory.maxThreshold) : '',
    })
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const payload = {
      projectId,
      itemId: form.itemId,
      quantity: Number(form.quantity),
      // A stock record keeps its LOT; only a new record names one.
      lotId: editing ? undefined : form.lotId || undefined,
      reservedQuantity: Number(form.reservedQuantity) || 0,
      location: form.location.trim() || undefined,
      inventoryStatus: form.inventoryStatus,
      minThreshold: form.minThreshold === '' ? undefined : Number(form.minThreshold),
      maxThreshold: form.maxThreshold === '' ? undefined : Number(form.maxThreshold),
    }
    try {
      if (editing) {
        await updateMutation.mutateAsync({
          inventoryId: editing.inventoryId,
          ...payload,
          expectedVersion: editing.version ?? undefined,
        })
      } else {
        const created = await createMutation.mutateAsync(payload)
        setAdded(inventoriesQuery.hasNextPage ? created : null)
        setReceived(created.lotId ? { lotId: created.lotId, lotNo: created.lotNo ?? created.lotId, itemId: created.itemId } : null)
      }
      resetForm()
    } catch {
      // Surfaced through the mutation error state below the form (includes rule-engine rejections).
    }
  }

  async function handleDelete(inventoryId: string) {
    if (!await askConfirm({ message: t('Delete this stock record?'), action: t('Delete'), danger: true })) return
    deleteMutation.mutate(inventoryId, {
      onSuccess: () => {
        if (editing?.inventoryId === inventoryId) resetForm()
        if (historyFor === inventoryId) setHistoryFor(null)
      },
    })
  }

  const itemLots = useItemLotsQuery(projectId, form.itemId)
  const historyLots = useItemLotsQuery(projectId, historyInventory?.itemId ?? '').data ?? []
  const quarantineMutation = useQuarantineMutation(projectId)
  const reverseMutation = useReverseTransactionMutation(projectId)
  const reversed = reversedIds(transactionsQuery.data ?? [])
  const formItem = items.find((item) => item.itemId === form.itemId)
  // Pointed out, not refused (docs/domain/storage-location.md SL3).
  const places = useStorageLocationsQuery(projectId).data ?? []
  const addConditionNote = conditionWarning(places, form.location, formItem?.itemCode, formItem?.details?.storageCondition)
  const lotTracked = formItem?.lotManageYn === 'Y'
  const selectableLots = (itemLots.data ?? []).filter(
    (lot) => lot.lotStatus !== 'closed' && lot.lotStatus !== 'quarantined',
  )

  const isPending = createMutation.isPending || updateMutation.isPending
  const saveError = createMutation.error ?? updateMutation.error
  // A 409 means the record moved since the form opened; the list is refetched, so offer its current values.
  const conflict = errorStatus(updateMutation.error) === 409
  const latestEditing = useStockRecordQuery(projectId, conflict && editing ? editing.inventoryId : null).data
  const reserved = Number(form.reservedQuantity) || 0
  const available = form.quantity === '' ? null : Number(form.quantity) - reserved

  return (
    <div className="ui-split ui-split--main-340">
      {/* Wide tables scroll inside this column instead of pushing the Add Stock form out of the page. */}
      <section className="ui-scroll-x">
        <LocationOptions projectId={projectId} />
        <ReorderList projectId={projectId} />
        <OpenOrderNeeds projectId={projectId} />
        <StockAlerts
          projectId={projectId}
          onShowRow={(inventoryId) => {
            setHistoryFor(inventoryId)
            // The history sits below the table; bring it into view once it has rendered.
            requestAnimationFrame(() => document.getElementById('stock-history')?.scrollIntoView({ block: 'start' }))
          }}
        />
        <StockImportPanel projectId={projectId} />
        <FefoIssuePanel projectId={projectId} items={items} />
        {inventoriesQuery.isLoading && <LoadingState message={t('Loading stock...')} />}
        {inventoriesQuery.isError && (
          <p className="ui-danger">{errorMessage(inventoriesQuery.error, t('Failed to load stock.'))}</p>
        )}
        {totals && totals.records > 0 && <StockValue value={totals} />}
        {totals && totals.low > 0 && (
          <p className="ui-danger ui-small ui-mt0">
            {t('{count} stock record(s) are below their minimum.', { count: totals.low })}
          </p>
        )}
        {/* Stays while a list is read, so that what is being typed is not taken away. */}
        {!(inventoriesQuery.isSuccess && inventories.length === 0 && !narrowed && !search.input) && <div role="search" aria-label={t('Find stock')} className="ui-wrap-row ui-caption ui-mb2">
          <label>{t('Item')}{' '}
            <select value={itemId} onChange={(event) => setItemId(event.target.value)}>
              <option value="">{t('All items')}</option>
              {items.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
            </select>
          </label>
          <SearchBox label={t('Search stock')} placeholder={t('place, LOT or item')} search={search} />
          <label><input type="checkbox" checked={lowOnly} onChange={(event) => setLowOnly(event.target.checked)} />{' '}{t('Only below the minimum')}</label>
        </div>}
        {inventoriesQuery.isSuccess && inventories.length === 0 && (narrowed
          ? <EmptyState message={t('No stock records match.')}>
            <button type="button" onClick={() => { setItemId(''); setLowOnly(false); search.clear() }}>{t('Clear the filter')}</button>
          </EmptyState>
          : <EmptyState message={t('No stock records yet. Add one to track quantities and let runs consume it.')} />)}
        {inventories.length > 0 && (
          <table aria-label={t('Stock list')} data-width="full">
            <thead>
              <tr className="ui-thead-row">
                <th className="inv-cell-roomy">{t('Item')}</th>
                <th className="inv-cell-roomy">{t('LOT')}</th>
                <th className="inv-cell-roomy">{t('Location')}</th>
                <th className="inv-cell-roomy ui-right">{t('On hand')}</th>
                <th className="inv-cell-roomy ui-right">{t('Reserved')}</th>
                <th className="inv-cell-roomy ui-right">{t('Available')}</th>
                <th className="inv-cell-roomy">{t('Status')}</th>
                <th className="inv-cell-roomy"><span className="sr-only">{t('Row actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {inventories.map((inv) => (
                <tr
                  key={inv.inventoryId}
                  style={{
                    borderBottom: '1px solid var(--border)',
                    background:
                      editing?.inventoryId === inv.inventoryId || historyFor === inv.inventoryId
                        ? 'var(--accent-bg)'
                        : undefined,
                  }}
                >
                  <td className="inv-cell-roomy">{itemLabel.get(inv.itemId) ?? inv.itemId}</td>
                  <td className="inv-cell-roomy">{inv.lotNo ? <code>{inv.lotNo}</code> : '-'}</td>
                  <td className="inv-cell-roomy">{inv.location ?? '-'}</td>
                  <td className="inv-cell-roomy ui-right ui-nowrap-text">{withUnit(formatQty(inv.quantity), inv.itemId)}</td>
                  <td className="inv-cell-roomy ui-right ui-nowrap-text">{withUnit(formatQty(inv.reservedQuantity), inv.itemId)}</td>
                  <td className="inv-cell-roomy ui-right ui-nowrap-text" style={{ fontWeight: 600, color: Number(inv.availableQuantity) < 0 ? 'var(--danger)' : undefined }}>
                    {withUnit(formatQty(inv.availableQuantity), inv.itemId)}
                  </td>
                  <td className="inv-cell-roomy">
                    <StatusBadge kind="inventory" status={inv.inventoryStatus} />
                    {LEVEL_BADGE[inv.stockLevel] && (
                      <span
                        title={
                          inv.stockLevel === 'low'
                            ? t('Available is below the minimum of {quantity}', { quantity: withUnit(formatQty(inv.minThreshold), inv.itemId) })
                            : t('On hand exceeds the maximum of {quantity}', { quantity: withUnit(formatQty(inv.maxThreshold), inv.itemId) })
                        }
                        className={`status status--${LEVEL_BADGE[inv.stockLevel]!.tone} inv-level`}
                      >
                        {t(LEVEL_BADGE[inv.stockLevel]!.label)}
                      </span>
                    )}
                  </td>
                  <td className="inv-cell-roomy ui-nowrap-text">
                    <button type="button" onClick={() => setHistoryFor(historyFor === inv.inventoryId ? null : inv.inventoryId)} data-act="gap">
                      {t('History')}
                    </button>
                    <RowMenu
                      name={[itemLabel.get(inv.itemId) ?? inv.itemId, inv.lotNo, inv.location].filter(Boolean).join(', ')}
                      actions={[
                        { label: t('Adjust'), onSelect: () => startEdit(inv) },
                        {
                          label: inv.inventoryStatus === 'quarantined' ? t('Release') : t('Quarantine'),
                          disabled: quarantineMutation.isPending,
                          onSelect: () => {
                            const release = inv.inventoryStatus === 'quarantined'
                            const question = inv.lotNo
                              ? t(release ? 'Release LOT {lot} (every stock record of it)?' : 'Quarantine LOT {lot} (every stock record of it)?', { lot: inv.lotNo })
                              : t(release ? 'Release this stock record?' : 'Quarantine this stock record?')
                            void askConfirm({ message: question, action: t(release ? 'Release' : 'Quarantine'), danger: !release }).then((yes) => {
                              if (yes) quarantineMutation.mutate({ inventoryId: inv.inventoryId, release })
                            })
                          },
                        },
                        { label: t('Delete'), onSelect: () => void handleDelete(inv.inventoryId), disabled: deleteMutation.isPending, danger: true },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <MoreRows query={inventoriesQuery} shown={inventories.length} oldestFirst />
        {added && <p role="status" className="ui-caption">
          {t('{item} was added at the end of the list.', { item: itemLabel.get(added.itemId) ?? added.itemId })}{' '}
          <button type="button" onClick={() => { setItemId(added.itemId); setLowOnly(false); search.clear(); setAdded(null) }}>{t('Show this item')}</button>
        </p>}
        {quarantineMutation.isError && (
          <p className="ui-danger ui-caption">
            {errorMessage(quarantineMutation.error, 'Failed to change quarantine.')}
          </p>
        )}
        {deleteMutation.isError && (
          <p className="ui-danger ui-caption">
            {errorMessage(deleteMutation.error, 'Failed to delete stock record.')}
          </p>
        )}

        {historyFor && (
          <div id="stock-history" className="ui-mt24">
            <h2 className="ui-as-h3 ui-mb2">
              {t('History — {item}', { item: historyInventory ? itemLabel.get(historyInventory.itemId) ?? historyInventory.itemId : historyFor })}
            </h2>
            {historyInventory && (() => {
              const earlier = earlierToIssue(historyInventory, historyStock, historyLots)
              const historyItem = items.find((item) => item.itemId === historyInventory.itemId)
              return (
                // No key: switching to the sooner LOT keeps the movement and quantity already typed.
                <StockMovementForm
                  projectId={projectId}
                  inventory={historyInventory}
                  earlier={earlier}
                  onUseEarlier={earlier ? () => setHistoryFor(earlier.inventory.inventoryId) : undefined}
                  unit={unitByItem.get(historyInventory.itemId)}
                  packUnit={historyItem?.purchaseUnit}
                  packQty={historyItem?.purchaseUnitQty}
                  itemCode={historyItem?.itemCode}
                  itemCondition={historyItem?.details?.storageCondition}
                />
              )
            })()}
            {transactionsQuery.isLoading && <p>{t('Loading history...')}</p>}
            {transactionsQuery.isError && (
              <p className="ui-danger">{errorMessage(transactionsQuery.error, 'Failed to load history.')}</p>
            )}
            {reverseMutation.isError && (
              <p className="ui-danger ui-caption">{errorMessage(reverseMutation.error, 'The reversal was refused.')}</p>
            )}
            {transactionsQuery.data && transactionsQuery.data.length === 0 && (
              <p className="inspector-hint">{t('No movements recorded.')}</p>
            )}
            {transactionsQuery.data && transactionsQuery.data.length > 0 && (
              <table aria-label={t('Stock history')} data-width="full" data-size="caption">
                <thead>
                  <tr className="ui-thead-row">
                    <th className="inv-cell-roomy">{t('When')}</th>
                    <th className="inv-cell-roomy">{t('Type')}</th>
                    <th className="inv-cell-roomy ui-right">{t('Δ On hand')}</th>
                    <th className="inv-cell-roomy ui-right">{t('On hand after')}</th>
                    <th className="inv-cell-roomy ui-right">{t('Available after')}</th>
                    <th className="inv-cell-roomy">{t('Note')}</th>
                    <th className="inv-cell-roomy"><span className="sr-only">{t('Row actions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {transactionsQuery.data.map((tx) => (
                    <tr key={tx.inventoryTransactionId} className="ui-row">
                      <td className="inv-cell-roomy ui-nowrap-text">
                        {tx.createdAt ? new Date(tx.createdAt).toLocaleString(dateLocale()) : '-'}
                      </td>
                      <td className="inv-cell-roomy"><code>{nameOf('ledgerType', tx.transactionType)}</code></td>
                      <td className="inv-cell-roomy ui-right ui-nowrap-text" style={{ color: Number(tx.quantityDelta) < 0 ? 'var(--danger)' : 'var(--success)' }}>
                        {withUnit(signed(tx.quantityDelta), historyInventory?.itemId)}
                      </td>
                      <td className="inv-cell-roomy ui-right ui-nowrap-text">{withUnit(formatQty(tx.quantityAfter), historyInventory?.itemId)}</td>
                      <td className="inv-cell-roomy ui-right ui-nowrap-text">{withUnit(formatQty(tx.availableAfter), historyInventory?.itemId)}</td>
                      <td className="inv-cell-roomy">{ledgerNote(tx.note) || '-'}</td>
                      <td className="inv-cell-roomy ui-nowrap-text">
                        {reversed.has(tx.inventoryTransactionId) ? (
                          <span className="ui-meta--tiny">{t('reversed')}</span>
                        ) : (
                          canReverse(tx, transactionsQuery.data ?? []) && (
                            <button
                              type="button"
                              disabled={reverseMutation.isPending}
                              onClick={async () => {
                                const reason = await askText({ message: t('Why is this movement being reversed?'), action: t('Reverse movement'), danger: true })
                                if (reason?.trim()) {
                                  reverseMutation.mutate({ inventoryTransactionId: tx.inventoryTransactionId, reason: reason.trim() })
                                }
                              }}
                              data-act="tiny"
                            >
                              {t('Reverse')}
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>

      <section className="ui-section">
        <h2 className="ui-as-h3 ui-mt0">{editing ? t('Adjust Stock') : t('Add Stock')}</h2>
        <form onSubmit={(e) => void handleSubmit(e)} className="ui-stack">
          {!editing && <ItemScanInput items={pickableItems(items)} onPick={(item) => setForm((f) => ({ ...f, itemId: item.itemId, lotId: '' }))} />}
          <label className="ui-field">
            <span>{t('Item *')}</span>
            <select
              value={form.itemId}
              onChange={(e) => setForm((f) => ({ ...f, itemId: e.target.value, lotId: '' }))}
              disabled={Boolean(editing)}
              required
            >
              <option value="" disabled>{t('Select item')}</option>
              {/* Inactive and discontinued items take no new stock; a record being adjusted keeps showing its own. */}
              {(editing ? items : pickableItems(items, form.itemId)).map((item) => (
                <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>
              ))}
            </select>
            {items.length === 0 && (
              <span className="ui-meta--tiny">{t('Create an item on the Items tab first.')}</span>
            )}
          </label>
          {lotTracked && !editing && (
            <label className="ui-field">
              <span>{t('LOT *')}</span>
              <select value={form.lotId} onChange={(e) => setForm((f) => ({ ...f, lotId: e.target.value }))} required>
                <option value="" disabled>{t('Select LOT')}</option>
                {selectableLots.map((lot) => (
                  <option key={lot.lotId} value={lot.lotId}>
                    {lot.lotNo}
                    {lot.expiryDate ? ` (${lot.expired ? 'expired' : 'exp.'} ${lot.expiryDate})` : ''}
                    {/* Its stock is held until quality releases the LOT (docs/domain/lot-release.md R2). */}
                    {lot.lotStatus === 'inspection_pending' ? ' ' + t('· held for receipt checks') : ''}
                  </option>
                ))}
              </select>
              {itemLots.isSuccess && selectableLots.length === 0 && (
                <span className="ui-meta--tiny">{t('This item tracks LOTs. Register one on the LOTs tab first.')}</span>
              )}
            </label>
          )}
          {editing?.lotNo && <span className="ui-meta">{t('LOT')} <code>{editing.lotNo}</code></span>}
          <div className="ui-cols-2">
            <label className="ui-field">
              <span>{t('On hand *')}</span>
              <input
                type="number"
                step="any"
                value={form.quantity}
                placeholder={unitByItem.get(form.itemId)}
                onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                required
              />
            </label>
            <label className="ui-field">
              <span>{t('Reserved')}</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form.reservedQuantity}
                onChange={(e) => setForm((f) => ({ ...f, reservedQuantity: e.target.value }))}
              />
            </label>
          </div>
          {available !== null && (
            <span className="ui-meta">
              {t('Available will be')} <strong>{withUnit(formatQty(available), form.itemId)}</strong>
              {editing && ` ${t('(was {availableQuantity})', { availableQuantity: withUnit(formatQty(editing.availableQuantity), editing.itemId) })}`}
            </span>
          )}
          <div className="ui-cols-2">
            <label className="ui-field">
              <span>{t('Min (reorder)')}</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form.minThreshold}
                placeholder="0"
                onChange={(e) => setForm((f) => ({ ...f, minThreshold: e.target.value }))}
              />
            </label>
            <label className="ui-field">
              <span>{t('Max')}</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form.maxThreshold}
                placeholder={t('none')}
                onChange={(e) => setForm((f) => ({ ...f, maxThreshold: e.target.value }))}
              />
            </label>
          </div>
          <label className="ui-field">
            <span>{t('Location')}</span>
            <input
              value={form.location}
              list={LOCATION_OPTIONS_ID}
              onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              placeholder={t('e.g. WH-A / Rack 3')}
            />
          </label>
          {addConditionNote && (
            <p role="note" aria-label={t('Storage condition')} className="ui-flush ui-caption ui-warning">{addConditionNote}</p>
          )}
          <label className="ui-field">
            <span>{t('Status')}</span>
            <select value={form.inventoryStatus} onChange={(e) => setForm((f) => ({ ...f, inventoryStatus: e.target.value }))}>
              {INVENTORY_STATUSES.map((status) => <option key={status} value={status}>{nameOf('inventoryStatus', status)}</option>)}
              {!INVENTORY_STATUSES.includes(form.inventoryStatus) && (
                <option value={form.inventoryStatus}>{nameOf('inventoryStatus', form.inventoryStatus)}</option>
              )}
            </select>
          </label>
          <div className="ui-actions">
            <button type="submit" disabled={isPending || items.length === 0}>
              {isPending ? t('Saving...') : editing ? t('Save adjustment') : t('Add')}
            </button>
            {editing && (
              <button type="button" onClick={resetForm} data-tone="ghost">
                {t('Cancel')}
              </button>
            )}
          </div>
          {editing && (
            <span className="ui-meta--tiny">
              {t('Saving records an "adjust" entry in this record\'s history.')}
            </span>
          )}
          {saveError && (
            <p className="ui-danger ui-caption ui-flush">{errorMessage(saveError, t('Failed to save stock.'))}</p>
          )}
          {conflict && latestEditing && (
            <button type="button" onClick={() => { updateMutation.reset(); startEdit(latestEditing) }}>
              {t('Load latest values ({quantity} on hand)', { quantity: withUnit(formatQty(latestEditing.quantity), latestEditing.itemId) })}
            </button>
          )}
        </form>
        {received && !editing && (
          <ReceivedLotChecks key={received.lotId} projectId={projectId} lot={received}
            itemLabel={(itemId) => itemLabel.get(itemId) ?? itemId} stock={receivedStock} onClose={() => setReceived(null)} />
        )}
      </section>
    </div>
  )
}

/** The stock on hand priced at unit cost; records of items without a cost are called out rather than counted as 0. */
function StockValue({ value }: { value: { value: number; uncosted: number } }) {
  return (
    <p className="ui-small ui-mb2 ui-mt0">
      {t('Stock value')} <strong>{formatQty(value.value)}</strong>
      {value.uncosted > 0 && (
        <span>
          {' '}· {t(value.uncosted === 1 ? '{count} record not counted (item has no unit cost)' : '{count} records not counted (item has no unit cost)', { count: value.uncosted })}
        </span>
      )}
    </p>
  )
}
