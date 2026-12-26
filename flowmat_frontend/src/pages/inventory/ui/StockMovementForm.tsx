import { useState, type FormEvent } from 'react'
import { useStockMovementMutation, useStockTransferMutation } from '../../../entities/inventory/api/useStockMovements'
import { useStorageLocationsQuery } from '../../../entities/inventory/api/useStorageLocations'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { InventoryDto } from '../../../shared/types/api'
import type { LotRecord } from '../model/fefoModel'
import { fromPacks } from '../model/stockAlertModel'
import { MOVEMENT_LABELS, MOVEMENT_TYPES, type MovementType } from '../model/stockModel'
import { conditionWarning } from '../model/storageConditionModel'
import { LOCATION_OPTIONS_ID } from './LocationOptions'
import { t } from '../../../shared/i18n/t'

type Action = MovementType | 'move'

/**
 * Records one movement against a stock record through the command API: the server keeps the stock invariants
 * (nothing below zero, reservations within what is on hand) and writes the history row in the same transaction.
 * "Move" sends a transfer to another place instead (docs/domain/stock-transfer.md). When issuing or reserving, a record of
 * a LOT that expires sooner ({@code earlier}) is pointed out, with a way to switch to it.
 */
export function StockMovementForm({
  projectId,
  inventory,
  earlier,
  onUseEarlier,
  unit,
  packUnit,
  packQty,
  itemCode,
  itemCondition,
}: {
  projectId: string
  inventory: InventoryDto
  earlier?: LotRecord | null
  onUseEarlier?: () => void
  /** The item's stock unit, which the quantities are in. */
  unit?: string
  /** What the item is bought in and how many stock units one holds; a receipt can then be typed in those units. */
  packUnit?: string | null
  packQty?: number | null
  /** The item and its storage condition, to point out a place kept differently (docs/domain/storage-location.md SL3). */
  itemCode?: string
  itemCondition?: string | null
}) {
  const withUnit = (value: number | null | undefined) => `${formatQty(value)} ${unit ?? ''}`.trim()
  const movement = useStockMovementMutation(projectId)
  const transfer = useStockTransferMutation(projectId)
  const [action, setAction] = useState<Action>('receipt')
  const [direction, setDirection] = useState<'increase' | 'decrease'>('increase')
  const [quantity, setQuantity] = useState('')
  const [packs, setPacks] = useState('')
  const [toLocation, setToLocation] = useState('')
  const [note, setNote] = useState('')
  const moving = action === 'move'
  const pending = movement.isPending || transfer.isPending
  const failure = moving ? transfer : movement
  const failureStatus = errorStatus(failure.error)
  const places = useStorageLocationsQuery(projectId).data ?? []
  const conditionNote = moving ? conditionWarning(places, toLocation, itemCode, itemCondition) : null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    try {
      if (moving) {
        await transfer.mutateAsync({
          fromInventoryId: inventory.inventoryId,
          toLocation: toLocation.trim(),
          quantity: Number(quantity),
          note: note.trim() || undefined,
        })
        setToLocation('')
      } else {
        await movement.mutateAsync({
          inventoryId: inventory.inventoryId,
          transactionType: action,
          quantity: Number(quantity),
          direction: action === 'adjustment' ? direction : undefined,
          note: note.trim() || undefined,
        })
      }
      setQuantity('')
      setPacks('')
      setNote('')
    } catch {
      // Shown below (e.g. "Not enough available stock: 3 available, 5 needed.").
    }
  }

  const quarantined = inventory.inventoryStatus === 'quarantined'

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      aria-label={t('Record stock movement')}
      aria-busy={pending}
      className="ui-movement-form"
    >
      <label className="ui-field ui-caption">
        <span>{t('Movement')}</span>
        <select
          value={action}
          disabled={pending}
          onChange={(e) => {
            setAction(e.target.value as Action)
            movement.reset()
            transfer.reset()
          }}
        >
          {MOVEMENT_TYPES.map((value) => <option key={value} value={value}>{t(MOVEMENT_LABELS[value])}</option>)}
          <option value="move">{t('Move to another place')}</option>
        </select>
      </label>
      <label className="ui-field ui-caption">
        <span>{t('Quantity')}</span>
        <input
          type="number"
          min="0"
          step="any"
          value={quantity}
          disabled={pending}
          onChange={(e) => {
            setQuantity(e.target.value)
            setPacks('')
          }}
          required
        />
      </label>
      {moving ? (
        <label className="ui-field ui-caption">
          <span>{t('To location')}</span>
          <input
            value={toLocation}
            disabled={pending}
            maxLength={100}
            list={LOCATION_OPTIONS_ID}
            onChange={(e) => setToLocation(e.target.value)}
            placeholder={t('from {location}, e.g. WH-B / Rack 2', { location: inventory.location ?? t('no location') })}
            required
          />
        </label>
      ) : (
        <label className="ui-field ui-caption">
          <span>{t('Note')}</span>
          <input disabled={pending} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. delivery 2026-09-24 / cycle count')} />
        </label>
      )}
      <button type="submit" disabled={pending}>{pending ? t('Saving...') : moving ? t('Move') : t('Record')}</button>
      {action === 'adjustment' && (
        <div role="radiogroup" aria-label={t('Adjustment direction')} data-span="row" className="ui-flex-12 ui-caption">
          {(['increase', 'decrease'] as const).map((value) => (
            <label key={value} className="ui-chip-group">
              <input disabled={pending} type="radio" name="adjustment-direction" checked={direction === value} onChange={() => setDirection(value)} />
              {value}
            </label>
          ))}
        </div>
      )}
      <span data-span="row" className="ui-form-note">
        {t('{available} available · {reserved} reserved', { available: withUnit(inventory.availableQuantity), reserved: withUnit(inventory.reservedQuantity) })}
        {quarantined ? ` · ${t('quarantined: issue, reserve and move are refused until released')}` : ''}
        {moving ? ` · ${t('reserved stock stays here; the stock joins the record of the same item and LOT at the new place')}` : ''}
      </span>
      {action === 'receipt' && packUnit && packQty ? (
        <label data-span="row" className="ui-inline--caption">
          <span>{t('or')}</span>
          <input
            aria-label={t('Receipt in {packUnit}', { packUnit })}
            type="number"
            min="0"
            step="any"
            value={packs}
            disabled={pending}
            data-width="tiny"
            onChange={(e) => {
              setPacks(e.target.value)
              const units = e.target.value.trim() === '' ? null : fromPacks(Number(e.target.value), packQty)
              setQuantity(units === null ? '' : String(units))
            }}
          />
          <span>
            {packUnit} × {formatQty(packQty)}
          </span>
        </label>
      ) : null}
      {earlier && (action === 'issue' || action === 'reserve') && (
        <p role="note" aria-label={t('Expires sooner')} data-span="row" className="ui-warning ui-caption ui-flush">
          {t('LOT {lot} expires {date}{before} and has {quantity} available at {place}.', {
            lot: earlier.lot.lotNo, date: earlier.lot.expiryDate ?? '',
            before: inventory.lotNo ? ` (${t('before this LOT {lot}', { lot: inventory.lotNo })})` : '',
            quantity: withUnit(earlier.inventory.availableQuantity), place: earlier.inventory.location ?? t('no location'),
          })}{' '}
          {onUseEarlier && (
            <button type="button" disabled={pending} data-act="tiny" onClick={onUseEarlier}>
              {t('Use that LOT')}
            </button>
          )}
        </p>
      )}
      {conditionNote && (
        <p role="note" aria-label={t('Storage condition')} data-span="row" className="ui-warning ui-caption ui-flush">
          {conditionNote}
        </p>
      )}
      {failure.isError && (
        <p role="alert" data-span="row" className="ui-danger ui-caption ui-flush">
          {errorMessage(failure.error, moving ? 'The move was refused.' : 'The movement was refused.')}
        </p>
      )}
      {failure.isError && (failureStatus === null || failureStatus >= 500) && (
        <p data-span="row" className="ui-caption ui-flush">
          {t('The result is unconfirmed. Retry with the same values before changing or leaving this history.')}
        </p>
      )}
    </form>
  )
}
