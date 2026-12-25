import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState, type FormEvent } from 'react'
import { useStockOfItems } from '../../../entities/inventory/api/useInventoriesQuery'
import { useLotsOfItems } from '../../../entities/inventory/api/useLots'
import { useEquipmentQuery } from '../../../entities/catalog/api/useEquipment'
import {
  useDecideRunCorrectionMutation,
  useRequestRunCorrectionMutation,
  useRunCorrectionsQuery,
} from '../../../entities/production/api/useRunCorrections'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { ItemDto, ProductionRunDto, ProductionRunItemDto } from '../../../shared/types/api'
import {
  buildCorrectionRequest,
  stockPlaceLabel,
  correctionStatusLabel,
  describeCorrectionLine,
  orderStockForPick,
  voidableRecordings,
  type CorrectionAddDraft,
  type CorrectionDraft,
} from '../model/correctionModel'
import { formatQty } from './runDisplay'
import { ItemScanInput } from '../../inventory/ui/ItemScanInput'
import { t } from '../../../shared/i18n/t'
import { askConfirm, askText } from '../../../shared/ui/ask'

const EMPTY_DRAFT: CorrectionDraft = { reason: '', voidRunItemIds: [], adds: [], outputQty: '' }
const EMPTY_ADD: CorrectionAddDraft = { direction: 'input', itemId: '', inventoryId: '', qty: '', unit: '' }

interface Props {
  projectId: string
  run: ProductionRunDto
  runItems: ProductionRunItemDto[]
  items: ItemDto[]
  itemLabel: (itemId: string) => string
  inventoryLabel: (inventoryId: string) => string
  itemUnitCode: (itemId: string) => string | undefined
}

/**
 * Corrections of a finished run (docs/domain/production-run-correction.md): anyone who can edit requests one with a
 * reason; the project owner approves it (which applies it) or rejects it.
 */
export function RunCorrectionsPanel({ projectId, run, runItems, items, itemLabel, inventoryLabel, itemUnitCode }: Props) {
  const runId = run.productionRunId
  const correctionsQuery = useRunCorrectionsQuery(runId)
  const requestMutation = useRequestRunCorrectionMutation(runId)
  const decideMutation = useDecideRunCorrectionMutation(runId, projectId)
  const equipmentList = useEquipmentQuery(projectId).data
  const equipmentLabel = (equipmentId: string) => {
    const one = (equipmentList ?? []).find((equipment) => equipment.equipmentId === equipmentId)
    return one ? one.equipmentCode ?? one.equipmentName : equipmentId
  }
  const [draft, setDraft] = useState<CorrectionDraft>(EMPTY_DRAFT)
  const addedItems = draft.adds.map((add) => add.itemId).filter(Boolean)
  const addedLots = useLotsOfItems(projectId, addedItems)
  const inventories = useStockOfItems(projectId, addedItems)
  const [formError, setFormError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  const corrections = correctionsQuery.data ?? []
  const pending = corrections.find((correction) => correction.status === 'pending_approval')
  const voidable = voidableRecordings(runItems)

  function updateAdd(index: number, patch: Partial<CorrectionAddDraft>) {
    setDraft((d) => ({ ...d, adds: d.adds.map((add, i) => (i === index ? { ...add, ...patch } : add)) }))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const result = buildCorrectionRequest(draft, run.actualOutputQty)
    if (!result.ok) {
      setFormError(result.error)
      return
    }
    setFormError(null)
    try {
      await requestMutation.mutateAsync(result.body)
      setDraft(EMPTY_DRAFT)
      setOpen(false)
    } catch {
      // Shown below the form.
    }
  }

  return (
    <section aria-label={t('Corrections')} className="ui-panel">
      <h3>{t('Corrections')}</h3>
      <p className="inspector-hint ui-mt0">
        {t('This run is finished. Wrong recordings are corrected here: the original rows stay, and stock, recordings and LOT genealogy change together once the project owner approves.')}
      </p>

      {correctionsQuery.isError && (
        <p className="ui-danger ui-caption">{errorMessage(correctionsQuery.error, t('Failed to load corrections.'))}</p>
      )}
      {corrections.length > 0 && (
        <ol className="ui-record-list">
          {corrections.map((correction) => (
            <li
              key={correction.productionRunCorrectionId}
              aria-label={t('Correction #{correctionNo}', { correctionNo: correction.correctionNo })}
              className="ui-preview ui-preview--roomy ui-caption"
            >
              <div className="ui-tile__head">
                <strong>#{correction.correctionNo}</strong>
                <span>{correctionStatusLabel(correction.status)}</span>
              </div>
              <div className="ui-tight">{correction.reason}</div>
              <ul className="ui-list ui-list--snug ui-tight">
                {correction.lines.map((line) => (
                  <li key={line.lineNo}>{describeCorrectionLine(line, runItems, itemLabel, formatQty, equipmentLabel)}</li>
                ))}
              </ul>
              <div className="ui-dim">
                {t('Requested by {who} on {when}', { who: correction.requestedBy, when: new Date(correction.requestedAt).toLocaleString(dateLocale()) })}
                {correction.decidedBy && correction.decidedAt && (
                  <>
                    <br />
                    {t('{decision} by {who} on', { decision: correction.status === 'applied' ? t('Approved') : t('Rejected'), who: correction.decidedBy })}{' '}
                    {new Date(correction.decidedAt).toLocaleString(dateLocale())}
                    {correction.decisionNote ? `: ${correction.decisionNote}` : ''}
                  </>
                )}
              </div>
              {correction.status === 'pending_approval' && (
                <div className="ui-tools ui-follow">
                  <button
                    type="button"
                    disabled={decideMutation.isPending}
                    onClick={async () => {
                      if (await askConfirm({ action: t('Apply correction'),
                        message: t('Apply correction #{correctionNo}? Stock and LOT genealogy change now.', { correctionNo: correction.correctionNo }) })) {
                        decideMutation.mutate({ correctionId: correction.productionRunCorrectionId, decision: 'approve' })
                      }
                    }}
                  >
                    {t('Approve')}
                  </button>
                  <button
                    type="button"
                    disabled={decideMutation.isPending}
                    onClick={async () => {
                      const note = await askText({ message: t('Why is this correction rejected?'), action: t('Reject correction') })
                      if (note?.trim()) {
                        decideMutation.mutate({
                          correctionId: correction.productionRunCorrectionId,
                          decision: 'reject',
                          note: note.trim(),
                        })
                      }
                    }}
                  >
                    {t('Reject')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {decideMutation.isError && (
        <p role="alert" className="ui-danger ui-caption">
          {errorMessage(decideMutation.error, t('The correction could not be decided.'))}
        </p>
      )}

      {pending ? (
        <p className="inspector-hint">{t('Correction #{correctionNo} is waiting for approval; request the next one after it.', { correctionNo: pending.correctionNo })}</p>
      ) : !open ? (
        <button type="button" onClick={() => setOpen(true)}>{t('Request correction')}</button>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="ui-stack ui-small">
          <label className="ui-stack--tight">
            <span>{t('Reason *')}</span>
            <input
              value={draft.reason}
              maxLength={500}
              onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))}
            />
          </label>

          <fieldset className="ui-preview">
            <legend>{t('Void recordings')}</legend>
            {voidable.length === 0 && <span className="inspector-hint">{t('No recordings to void.')}</span>}
            {voidable.map((item) => (
              <label key={item.productionRunItemId} className="ui-choice">
                <input
                  type="checkbox"
                  checked={draft.voidRunItemIds.includes(item.productionRunItemId)}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      voidRunItemIds: e.target.checked
                        ? [...d.voidRunItemIds, item.productionRunItemId]
                        : d.voidRunItemIds.filter((id) => id !== item.productionRunItemId),
                    }))
                  }
                />
                {item.direction} {itemLabel(item.itemId)} {formatQty(item.actualQty ?? item.plannedQty)} {item.unit}
                {item.inventoryId ? ` · ${inventoryLabel(item.inventoryId)}` : ''}
              </label>
            ))}
          </fieldset>

          <fieldset className="ui-preview ui-grid">
            <legend>{t('Add recordings')}</legend>
            {draft.adds.map((add, index) => {
              const lotTracked = items.find((item) => item.itemId === add.itemId)?.lotManageYn === 'Y'
              const stock = inventories.filter((inv) => inv.itemId === add.itemId)
              return (
                <div key={index} aria-label={t('Added recording {v1}', { v1: index + 1 })} className="ui-stack--snug">
                  <div className="ui-flex-row">
                    {(['input', 'output'] as const).map((direction) => (
                      <label key={direction} className="ui-choice ui-choice--tight">
                        <input
                          type="radio"
                          name={`correction-direction-${index}`}
                          checked={add.direction === direction}
                          onChange={() => updateAdd(index, { direction })}
                        />
                        {direction}
                      </label>
                    ))}
                    <button
                      type="button"
                      data-act="trail"
                      onClick={() => setDraft((d) => ({ ...d, adds: d.adds.filter((_, i) => i !== index) }))}
                    >
                      {t('Remove')}
                    </button>
                  </div>
                  <ItemScanInput
                    items={items}
                    onPick={(item) => updateAdd(index, { itemId: item.itemId, inventoryId: '', unit: itemUnitCode(item.itemId) ?? add.unit })}
                  />
                  <label className="ui-stack--tight">
                    <span>{t('Item')}</span>
                    <select
                      value={add.itemId}
                      onChange={(e) =>
                        updateAdd(index, { itemId: e.target.value, inventoryId: '', unit: itemUnitCode(e.target.value) ?? add.unit })
                      }
                    >
                      <option value="" disabled>{t('Select item')}</option>
                      {items.map((item) => (
                        <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>
                      ))}
                    </select>
                  </label>
                  <div className="ui-pair ui-pair--unit">
                    <label className="ui-stack--tight">
                      <span>{t('Quantity')}</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={add.qty}
                        onChange={(e) => updateAdd(index, { qty: e.target.value })}
                      />
                    </label>
                    <label className="ui-stack--tight">
                      <span>{t('Unit')}</span>
                      <input value={add.unit} onChange={(e) => updateAdd(index, { unit: e.target.value })} />
                    </label>
                  </div>
                  <label className="ui-stack--tight">
                    <span>{lotTracked ? t('LOT') : t('Stock record')}</span>
                    <select
                      value={add.inventoryId}
                      disabled={!add.itemId || stock.length === 0}
                      onChange={(e) => updateAdd(index, { inventoryId: e.target.value })}
                    >
                      <option value="" disabled={lotTracked}>{lotTracked ? t('Select LOT') : t("Don't adjust stock")}</option>
                      {orderStockForPick(stock, addedLots).map(({ inventory: inv, expiryDate, expired }) => (
                        <option
                          key={inv.inventoryId}
                          value={inv.inventoryId}
                          // Expired LOTs cannot go into production (docs/domain/lot-expiry.md).
                          disabled={expired && add.direction === 'input'}
                        >
                          {stockPlaceLabel(inv)} ({t('available {quantity}', { quantity: formatQty(inv.availableQuantity) })})
                          {expiryDate ? ` · ${expired ? 'expired' : 'exp.'} ${expiryDate}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )
            })}
            <button type="button" onClick={() => setDraft((d) => ({ ...d, adds: [...d.adds, EMPTY_ADD] }))}>
              {t('Add a recording')}
            </button>
          </fieldset>

          <label className="ui-stack--tight">
            <span>{t('Corrected output qty')}</span>
            <input
              type="number"
              min="0"
              step="any"
              value={draft.outputQty}
              placeholder={t('now {actualOutputQty}', { actualOutputQty: formatQty(run.actualOutputQty) })}
              onChange={(e) => setDraft((d) => ({ ...d, outputQty: e.target.value }))}
            />
          </label>

          <div className="ui-flex-row">
            <button type="submit" disabled={requestMutation.isPending}>
              {requestMutation.isPending ? t('Requesting...') : t('Request')}
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(EMPTY_DRAFT)
                setFormError(null)
                setOpen(false)
              }}
            >
              {t('Discard')}
            </button>
          </div>
          {(formError || requestMutation.isError) && (
            <p role="alert" className="ui-danger ui-caption ui-flush">
              {formError ?? errorMessage(requestMutation.error, t('The correction could not be requested.'))}
            </p>
          )}
        </form>
      )}
    </section>
  )
}
