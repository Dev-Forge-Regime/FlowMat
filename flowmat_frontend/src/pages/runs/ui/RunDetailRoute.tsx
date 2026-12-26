import { useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useProductionRunQuery } from '../../../entities/production/api/useProductionRunQuery'
import { useWorkflowRevisionsQuery } from '../../../entities/workflow/api/useWorkflowRevisions'
import { useProductionRunItemsQuery } from '../../../entities/production/api/useProductionRunItemsQuery'
import { useRecordRunItemMutation } from '../../../entities/production/api/useRecordRunItemMutation'
import { useAllocateRunInputMutation } from '../../../entities/production/api/useAllocateRunInputMutation'
import { useCancelRunItemMutation } from '../../../entities/production/api/useCancelRunItemMutation'
import { useFinishProductionRunMutation } from '../../../entities/production/api/useFinishProductionRunMutation'
import { useStockOfItems } from '../../../entities/inventory/api/useInventoriesQuery'
import { useItemLotsQuery } from '../../../entities/inventory/api/useLots'
import { useWarehouseTasksQuery } from '../../../entities/inventory/api/useWarehouseTasks'
import { useUnitsQuery } from '../../../entities/catalog/api/useUnitsQuery'
import { useRunQualityChecklistQuery } from '../../../entities/quality/api/useInspectionStandards'
import { finishQualityWarning } from '../../../entities/quality/model/standardModel'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import type { BomOutputDto, ProductionRunItemDto } from '../../../shared/types/api'
import { canAllocateAgain, cancelSummary, recordedAgainstPlan, remainingOfPlan } from '../model/runPlan'
import { inputLotOptions, stockPlaceLabel } from '../model/correctionModel'
import { RunCorrectionsPanel } from './RunCorrectionsPanel'
import { RunQualityPanel } from './RunQualityPanel'
import { RunCostPanel } from './RunCostPanel'
import { RunSetupPanel } from './RunSetupPanel'
import { RunEquipmentTimePanel } from './RunEquipmentTimePanel'
import { RunLaborCost } from './RunLaborCost'
import { RunLaborPanel } from './RunLaborPanel'
import { RunExpectedOutputs } from './RunExpectedOutputs'
import { useBomRequirementsQuery } from '../../../entities/bom/api/useBoms'
import { finishByProductNote, finishOutput } from '../../inventory/model/bomLineTypeModel'
import { ChecklistFinishNote, RunInstructionChecklist } from './RunInstructionChecklist'
import { RunStepsPanel } from './RunStepsPanel'
import { RunStepTiming } from './RunStepTiming'
import { formatQty, isRunOpen } from './runDisplay'
import { StatusBadge } from '../../../shared/ui/StatusBadge'
import './runs.css'
import { ItemScanInput } from '../../inventory/ui/ItemScanInput'
import { stagingPlacesFor } from '../../inventory/model/warehouseTaskModel'
import { nameOf, t } from '../../../shared/i18n/t'
import { askConfirm, askEither, askText } from '../../../shared/ui/ask'


const EMPTY_ITEM_FORM = {
  itemId: '',
  direction: 'input' as 'input' | 'output',
  plannedQty: '',
  actualQty: '',
  unit: 'ea',
  inventoryId: '',
}

/** A failure without an answer from the server (or a 5xx) may still have been recorded: resend it unchanged. */
function unconfirmed(error: unknown): boolean {
  const status = errorStatus(error)
  return status === null || status >= 500
}

export function RunDetailRoute() {
  const { projectId = '', runId = '' } = useParams<{ projectId: string; runId: string }>()

  const runQuery = useProductionRunQuery(runId)
  const runItemsQuery = useProductionRunItemsQuery(runId)
  const itemsQuery = useItemsQuery(projectId)
  const allUnits = useUnitsQuery(true).data ?? []
  const unitCodeById = new Map(allUnits.map((unit) => [unit.unitId, unit.unitCode]))

  /** Selecting an item pre-fills its catalog unit; items with a unit only accept units of the same type. */
  function selectItem(itemId: string) {
    const item = (itemsQuery.data ?? []).find((candidate) => candidate.itemId === itemId)
    const unitCode = item?.unitId ? unitCodeById.get(item.unitId) : undefined
    setItemForm((f) => ({ ...f, itemId, inventoryId: '', unit: unitCode ?? f.unit }))
  }

  /** Copies a BOM plan line into the record form: what is still unrecorded becomes the actual quantity. */
  function fillFromPlan(planned: ProductionRunItemDto) {
    const remaining = remainingOfPlan(planned, runItemsQuery.data ?? [])
    setItemForm({
      itemId: planned.itemId,
      direction: 'input',
      plannedQty: String(planned.plannedQty),
      actualQty: String(remaining > 0 ? remaining : planned.plannedQty),
      unit: planned.unit,
      inventoryId: '',
    })
    document.getElementById('record-run-item')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /** Copies an expected by-product or waste into the record form as an output (docs/domain/bom-by-products.md). */
  function fillFromOutput(output: BomOutputDto, remaining: number) {
    setItemForm({
      itemId: output.itemId,
      direction: 'output',
      plannedQty: String(output.itemQuantity),
      actualQty: String(remaining > 0 ? remaining : output.itemQuantity),
      unit: output.itemUnit,
      inventoryId: '',
    })
    document.getElementById('record-run-item')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const recordMutation = useRecordRunItemMutation(runId, projectId)
  const allocateMutation = useAllocateRunInputMutation(runId, projectId)
  const [allocation, setAllocation] = useState<string | null>(null)
  const cancelMutation = useCancelRunItemMutation(runId, projectId)
  const [cancelNote, setCancelNote] = useState<string | null>(null)
  const finishMutation = useFinishProductionRunMutation()
  // The same query the run's quality checklist uses, so finishing can warn about checks not done.
  const qualityWarning = finishQualityWarning(useRunQualityChecklistQuery(projectId, runId).data)

  const [itemForm, setItemForm] = useState(EMPTY_ITEM_FORM)
  const lots = useItemLotsQuery(projectId, itemForm.itemId).data ?? []
  const [actualOutputQty, setActualOutputQty] = useState('')

  const run = runQuery.data
  const revisionsQuery = useWorkflowRevisionsQuery(run?.workflowId ?? '')
  // Done picks are only read for a run with a work order; their places are offered first as inputs.
  const doneTasks = useWarehouseTasksQuery(run?.workOrderId ? projectId : '', 'done', run?.workOrderId ?? undefined).data
  const stagedAt = useMemo(() => stagingPlacesFor(doneTasks ?? [], run?.workOrderId ?? null), [doneTasks, run?.workOrderId])
  const workflowRevision = revisionsQuery.data?.find(
    (revision) => revision.workflowRevisionId === run?.workflowRevisionId,
  )
  // The same lists from render to render until their queries change, so the totals and labels are not redone each time.
  const runItems = useMemo(() => runItemsQuery.data ?? [], [runItemsQuery.data])
  // The stock of what the run recorded, for its places, and of the item being recorded, to choose from.
  const inventories = useStockOfItems(projectId, [...runItems.map((item) => item.itemId), itemForm.itemId].filter(Boolean))
  const itemLabel = useMemo(
    () => new Map((itemsQuery.data ?? []).map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`])),
    [itemsQuery.data],
  )
  const inventoryLabel = useMemo(
    () =>
      new Map(
        inventories.map((inv) => [inv.inventoryId, stockPlaceLabel(inv)]),
      ),
    [inventories],
  )
  const inventoriesForItem = inventories.filter((inv) => inv.itemId === itemForm.itemId)
  // LOT-tracked items are only recorded against a LOT (its stock record); the server refuses anything else.
  const lotTracked = (itemsQuery.data ?? []).find((item) => item.itemId === itemForm.itemId)?.lotManageYn === 'Y'
  const selectedItemUnit = allUnits.find(
    (unit) => unit.unitId === (itemsQuery.data ?? []).find((item) => item.itemId === itemForm.itemId)?.unitId,
  )
  const compatibleUnits = selectedItemUnit
    ? allUnits.filter(
        (unit) =>
          unit.unitType === selectedItemUnit.unitType && (unit.activeYn === 'Y' || unit.unitId === selectedItemUnit.unitId),
      )
    : []

  const totals = useMemo(() => {
    const sum = (direction: string) =>
      runItems
        // BOM rows are the plan, not something that was recorded.
        .filter((item) => item.direction === direction && item.quantitySource !== 'bom' && !item.cancelled)
        .reduce((acc, item) => acc + Number(item.actualQty ?? item.plannedQty ?? 0), 0)
    return { input: sum('input'), output: sum('output') }
  }, [runItems])

  // The query behind "Also comes out": finishing says which by-products and waste are not recorded yet.
  const expectedOutputs = useBomRequirementsQuery(run?.bomId ?? null, Number(run?.plannedOutputQty ?? 0)).data?.outputs
  const byProductNote = run && expectedOutputs
    ? finishByProductNote(expectedOutputs, runItems, (itemId) => itemLabel.get(itemId) ?? itemId, Number(run.plannedOutputQty),
      finishOutput(actualOutputQty, run.targetItemId, runItems, Number(run.plannedOutputQty)))
    : null

  async function handleRecord(e: FormEvent) {
    e.preventDefault()
    // What was typed while this was saving is a new draft: it stays when the save ends.
    const submitted = itemForm
    try {
      await recordMutation.mutateAsync({
        productionRunId: runId,
        itemId: itemForm.itemId,
        direction: itemForm.direction,
        plannedQty: Number(itemForm.plannedQty),
        actualQty: itemForm.actualQty === '' ? undefined : Number(itemForm.actualQty),
        unit: itemForm.unit.trim(),
        inventoryId: itemForm.inventoryId || undefined,
      })
      setItemForm((f) => (f === submitted ? { ...EMPTY_ITEM_FORM, direction: f.direction, unit: f.unit } : f))
    } catch {
      // Surfaced through the mutation error state below the form (includes rule-engine rejections).
    }
  }

  async function handleFinish(e: FormEvent) {
    e.preventDefault()
    // An empty field finishes with what the field shows: the run's recorded output of its product, else the plan. The
    // order's produced quantity and the run's cost per unit count this number.
    const made = finishOutput(actualOutputQty, run?.targetItemId ?? null, runItems, Number(run?.plannedOutputQty ?? 0))
    const question = t('Finish this run with {made} made? Items can no longer be recorded afterwards.', { made: formatQty(made) })
    if (!await askConfirm({ message: [question, qualityWarning, byProductNote].filter(Boolean).join('\n\n'), action: t('Finish run') })) return
    finishMutation.mutate({
      productionRunId: runId,
      actualOutputQty: made,
    })
  }

  const backLink = run ? `/projects/${projectId}/runs?workflowId=${run.workflowId}` : `/projects/${projectId}/runs`

  return (
    <div className="app-page">
      <Link to={backLink} className="ui-back-link">{t('Back to runs')}</Link>

      {runQuery.isLoading && <p>{t('Loading run...')}</p>}
      {runQuery.isError && <p className="ui-danger">{errorMessage(runQuery.error, t('Failed to load run.'))}</p>}

      {run && (
        <>
          <h1 className="ui-flex-12--center">
            <code>{run.runNumber}</code>
            <StatusBadge kind="run" status={run.runStatus.toLowerCase()} />
          </h1>

          <dl className="run-figures">
            {[
              ['Planned output', formatQty(run.plannedOutputQty)],
              ['Actual output', formatQty(run.actualOutputQty)],
              ['Recorded inputs', formatQty(totals.input)],
              ['Recorded outputs', formatQty(totals.output)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{t(label)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <dl className="run-facts">
            {[
              ['Type', run.runType ? nameOf('runType', run.runType) : '-'],
              ['Workflow revision', run.workflowRevisionId
                ? t('v{revision} (fixed at start)', { revision: workflowRevision?.revisionNo ?? '?' })
                : t('Legacy draft')],
              ['Target item', run.targetItemId ? itemLabel.get(run.targetItemId) ?? run.targetItemId : '-'],
              ...(run.bomId ? [['BOM', t('v{revision} (fixed at start)', { revision: run.bomVersion ?? '?' })]] : []),
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{t(label)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          <div className="ui-split ui-split--side-320">
            <section>
              <h3 className="ui-mt0">{t('Recorded items')}</h3>
              {cancelMutation.isError && (
                <p className="ui-danger ui-caption">
                  {errorMessage(cancelMutation.error, t('The item could not be cancelled.'))}
                </p>
              )}
              {cancelNote && <p role="status" className="ui-caption">{cancelNote}</p>}
              {runItemsQuery.isLoading && <p>{t('Loading items...')}</p>}
              {runItemsQuery.isError && (
                <p className="ui-danger">{errorMessage(runItemsQuery.error, t('Failed to load run items.'))}</p>
              )}
              {!runItemsQuery.isLoading && runItems.length === 0 && (
                <p className="inspector-hint">{t('No material movements recorded yet.')}</p>
              )}
              {runItems.length > 0 && (
                <div className="ui-scroll-x"><table aria-label={t('Recorded items')} data-width="full" data-density="cozy">
                  <thead>
                    <tr className="ui-thead-row">
                      <th>{t('Direction')}</th>
                      <th>{t('Item')}</th>
                      <th className="ui-right">{t('Planned')}</th>
                      <th className="ui-right">{t('Actual')}</th>
                      <th>{t('Unit')}</th>
                      <th>{t('Inventory')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runItems.map((item) => (
                      <tr
                        key={item.productionRunItemId}
                        title={cancelSummary(item) ?? undefined}
                        className="ui-row"
                        style={{ ...(item.cancelled ? { opacity: 0.45, textDecoration: 'line-through' } : {}) }}
                      >
                        <td className="ui-nowrap-text">
                          {item.direction === 'input' ? '↓ ' : '↑ '}{nameOf('direction', item.direction)}
                        </td>
                        <td>
                          {itemLabel.get(item.itemId) ?? item.itemId}
                          {item.quantitySource === 'bom' && (
                            <span
                              title={t('Planned from the BOM when the run started')}
                              className="ui-chip"
                            >
                              {t('BOM')}
                            </span>
                          )}
                          {item.viaItemId && (
                            <span
                              title={t('Expanded through this phantom sub-assembly')}
                              className="ui-chip"
                            >
                              {t('via {item}', { item: itemLabel.get(item.viaItemId) ?? item.viaItemId })}
                            </span>
                          )}
                          {item.quantitySource === 'correction' && (
                            <span
                              title={t('Added by a correction of this finished run')}
                              className="ui-chip"
                            >
                              {t('correction')}
                            </span>
                          )}
                        </td>
                        <td className="ui-right">{formatQty(item.plannedQty)}</td>
                        <td
                          className="ui-right"
                          title={item.quantitySource === 'bom' ? t('Recorded so far against this plan line (same item and unit)') : undefined}
                        >
                          {item.quantitySource === 'bom'
                            ? <span className="ui-dim">{formatQty(recordedAgainstPlan(item, runItems))}</span>
                            : formatQty(item.actualQty)}
                        </td>
                        <td className="ui-dim">{item.unit}</td>
                        <td className="ui-dim">
                          {item.inventoryId ? inventoryLabel.get(item.inventoryId) ?? item.inventoryId : '-'}
                          {item.quantitySource === 'bom' && isRunOpen(run.runStatus) && (
                            <button type="button" onClick={() => fillFromPlan(item)} data-act="inline">
                              {t('Record')}
                            </button>
                          )}
                          {item.cancelled && (
                            <span className="ui-chip--link">{t('cancelled')}</span>
                          )}
                          {item.quantitySource !== 'bom' && !item.cancelled && isRunOpen(run.runStatus) && (
                            <button
                              type="button"
                              disabled={cancelMutation.isPending}
                              onClick={async () => {
                                const reason = await askText({
                                  message: t('Why is this recording being cancelled? Its stock movement will be reversed.'), action: t('Cancel recording') })
                                if (reason?.trim()) {
                                  // An input of a work order's run may go back to the order instead of free stock (R4).
                                  const reallocate = canAllocateAgain(item, run) ? await askEither({
                                    message: t('Allocate the returned stock to the work order again?'),
                                    action: t('Keep it for the order'), other: t('Return it to free stock') }) : false
                                  // Neither answer (Escape, leaving the screen): the recording stays as it was.
                                  if (reallocate === null) return
                                  setCancelNote(null)
                                  cancelMutation.mutate({ productionRunItemId: item.productionRunItemId, reason: reason.trim(), reallocate },
                                    { onSuccess: () => setCancelNote(reallocate ? t('Cancelled. The returned stock is allocated to the work order again.') : null) })
                                }
                              }}
                              data-act="inline"
                            >
                              {t('Cancel')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
              <RunExpectedOutputs
                bomId={run.bomId}
                plannedOutputQty={Number(run.plannedOutputQty)}
                runItems={runItems}
                items={itemsQuery.data ?? []}
                open={isRunOpen(run.runStatus)}
                madeQty={run.runStatus.toLowerCase() === 'finished' ? Number(run.actualOutputQty ?? 0) : null}
                onRecord={fillFromOutput}
              />
              <RunStepsPanel runId={runId} open={isRunOpen(run.runStatus)} />
              <RunStepTiming runId={runId} />
              <RunInstructionChecklist projectId={projectId} runId={runId} />
            </section>

            <div className="ui-stack--wide run-side">
              {isRunOpen(run.runStatus) ? (
                <>
                  <section className="ui-panel">
                    <h3 className="ui-mt0">{t('Record Item')}</h3>
                    <form id="record-run-item" onSubmit={(e) => void handleRecord(e)} className="ui-stack">
                      <div className="ui-flex-12">
                        {(['input', 'output'] as const).map((direction) => (
                          <label key={direction} className="ui-chip-group">
                            <input
                              type="radio"
                              name="direction"
                              checked={itemForm.direction === direction}
                              onChange={() => setItemForm((f) => ({ ...f, direction }))}
                            />
                            {nameOf('direction', direction)}
                          </label>
                        ))}
                      </div>
                      <ItemScanInput items={itemsQuery.data ?? []} onPick={(item) => selectItem(item.itemId)} />
                      <label className="ui-field">
                        <span>{t('Item *')}</span>
                        <select
                          value={itemForm.itemId}
                          onChange={(e) => selectItem(e.target.value)}
                          required
                        >
                          <option value="" disabled>{t('Select item')}</option>
                          {(itemsQuery.data ?? []).map((item) => (
                            <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>
                          ))}
                        </select>
                      </label>
                      <div className="ui-cols-2-70">
                        <label className="ui-field">
                          <span>{t('Planned *')}</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={itemForm.plannedQty}
                            onChange={(e) => setItemForm((f) => ({ ...f, plannedQty: e.target.value }))}
                            required
                          />
                        </label>
                        <label className="ui-field">
                          <span>{t('Actual')}</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={itemForm.actualQty}
                            onChange={(e) => setItemForm((f) => ({ ...f, actualQty: e.target.value }))}
                          />
                        </label>
                        <label className="ui-field">
                          <span>{t('Unit *')}</span>
                          {compatibleUnits.length > 0 ? (
                            // The server converts to the item's unit and rejects other unit types.
                            <select
                              value={itemForm.unit}
                              onChange={(e) => setItemForm((f) => ({ ...f, unit: e.target.value }))}
                              required
                            >
                              {compatibleUnits.map((unit) => (
                                <option key={unit.unitId} value={unit.unitCode}>{unit.unitCode}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={itemForm.unit}
                              onChange={(e) => setItemForm((f) => ({ ...f, unit: e.target.value }))}
                              required
                            />
                          )}
                        </label>
                      </div>
                      <label className="ui-field">
                        <span>{lotTracked ? t('LOT *') : t('Inventory')}</span>
                        <select
                          value={itemForm.inventoryId}
                          onChange={(e) => setItemForm((f) => ({ ...f, inventoryId: e.target.value }))}
                          disabled={!itemForm.itemId || inventoriesForItem.length === 0}
                          required={lotTracked}
                        >
                          <option value="" disabled={lotTracked}>{lotTracked ? t('Select LOT') : t("Don't adjust stock")}</option>
                          {inputLotOptions(inventoriesForItem, lots, itemForm.direction, stagedAt).map(({ inventory: inv, expiryDate, expired, disabled, useFirst, staged }) => (
                            <option key={inv.inventoryId} value={inv.inventoryId} disabled={disabled}>
                              {inventoryLabel.get(inv.inventoryId)} ({t('available {quantity}', { quantity: formatQty(inv.availableQuantity) })})
                              {expiryDate ? ` · ${t('expires {date}', { date: expiryDate })}` : ''}
                              {expired ? ` — ${t('expired')}` : ''}
                              {inv.inventoryStatus === 'quarantined' ? ` — ${t('quarantined')}` : ''}
                              {useFirst ? ` · ${t('use first')}` : ''}
                              {staged ? ` · ${t('picked for this order')}` : ''}
                            </option>
                          ))}
                        </select>
                        {lotTracked && inventoriesForItem.length === 0 && (
                          <span className="ui-tiny ui-warning">
                            {t('This item tracks LOTs. Register a LOT and its stock record on the Inventory page first.')}
                          </span>
                        )}
                        {itemForm.inventoryId && (
                          <span className="ui-meta--tiny">
                            {itemForm.direction === 'input'
                              ? t('Stock will be decreased by the actual (or planned) quantity.')
                              : t('Stock will be increased by the actual (or planned) quantity.')}
                          </span>
                        )}
                      </label>
                      <button type="submit" disabled={recordMutation.isPending}>
                        {recordMutation.isPending ? t('Recording...') : t('Record')}
                      </button>
                      {itemForm.direction === 'input' && lotTracked && (
                        <button
                          type="button"
                          disabled={allocateMutation.isPending || !(Number(itemForm.actualQty || itemForm.plannedQty) > 0)}
                          title={t('Take the quantity from the LOTs that expire first, one recording per LOT')}
                          onClick={() => {
                            setAllocation(null)
                            const submitted = itemForm
                            allocateMutation.mutate(
                              {
                                productionRunId: runId,
                                itemId: itemForm.itemId,
                                quantity: Number(itemForm.actualQty || itemForm.plannedQty),
                                unit: itemForm.unit,
                              },
                              {
                                onSuccess: (recorded) => {
                                  const lotNo = new Map(lots.map((lot) => [lot.lotId, lot.lotNo]))
                                  setAllocation(
                                    `${recorded.length === 1 ? t('Recorded from {count} LOT', { count: recorded.length }) : t('Recorded from {count} LOTs', { count: recorded.length })}: `
                                      + recorded.map((row) => `${lotNo.get(row.lotId ?? '') ?? row.lotId} ${formatQty(row.actualQty)} ${row.unit}`).join(', '),
                                  )
                                  setItemForm((f) => (f === submitted ? EMPTY_ITEM_FORM : f))
                                },
                              },
                            )
                          }}
                        >
                          {allocateMutation.isPending ? t('Splitting...') : t('Split over LOTs (FEFO)')}
                        </button>
                      )}
                      {allocation && (
                        <p role="status" className="ui-success ui-caption ui-flush">
                          {allocation}
                        </p>
                      )}
                      {allocateMutation.isError && (
                        <p role="alert" className="ui-danger ui-caption ui-flush">
                          {errorMessage(allocateMutation.error, t('The LOTs could not be split.'))}
                        </p>
                      )}
                      {recordMutation.isError && (
                        <p role="alert" className="ui-danger ui-caption ui-flush">
                          {errorMessage(recordMutation.error, t('Failed to record item.'))}
                        </p>
                      )}
                      {[recordMutation, allocateMutation].some((mutation) => mutation.isError && unconfirmed(mutation.error)) && (
                        <p className="inspector-hint ui-flush">
                          {t('The result is unconfirmed. Press the same button again with the same values before changing them: a recording already made is not made twice.')}
                        </p>
                      )}
                    </form>
                  </section>

                  <section className="ui-panel">
                    <h3 className="ui-mt0">{t('Finish Run')}</h3>
                    <form onSubmit={handleFinish} className="ui-stack">
                      <label className="ui-field">
                        <span>{t('Actual output qty')}</span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={actualOutputQty}
                          placeholder={formatQty(finishOutput('', run.targetItemId, runItems, Number(run.plannedOutputQty)))}
                          onChange={(e) => setActualOutputQty(e.target.value)}
                        />
                      </label>
                      <ChecklistFinishNote runId={runId} />
                      {qualityWarning && (
                        <p role="note" aria-label={t('Quality before finishing')} className="ui-warning ui-caption ui-flush">
                          {qualityWarning}
                        </p>
                      )}
                      {byProductNote && (
                        <p role="note" aria-label={t('By-products before finishing')} className="ui-warning ui-caption ui-flush">
                          {byProductNote}
                        </p>
                      )}
                      <button type="submit" disabled={finishMutation.isPending}>
                        {finishMutation.isPending ? t('Finishing...') : t('Finish')}
                      </button>
                      {finishMutation.isError && (
                        <p className="ui-danger ui-caption ui-flush">
                          {errorMessage(finishMutation.error, t('Failed to finish run.'))}
                        </p>
                      )}
                    </form>
                  </section>
                </>
              ) : (
                <>
                  <p className="inspector-hint">{t('This run is {status}; no further items can be recorded.', { status: nameOf('runStatus', run.runStatus) })}</p>
                  {run.runStatus === 'finished' && (
                    <RunCorrectionsPanel
                      projectId={projectId}
                      run={run}
                      runItems={runItems}
                      items={itemsQuery.data ?? []}
                      itemLabel={(itemId) => itemLabel.get(itemId) ?? itemId}
                      inventoryLabel={(inventoryId) => inventoryLabel.get(inventoryId) ?? inventoryId}
                      itemUnitCode={(itemId) => {
                        const unitId = (itemsQuery.data ?? []).find((item) => item.itemId === itemId)?.unitId
                        return unitId ? unitCodeById.get(unitId) : undefined
                      }}
                    />
                  )}
                </>
              )}
              <RunCostPanel runId={run.productionRunId} />
              <RunSetupPanel projectId={projectId} runId={run.productionRunId} open={isRunOpen(run.runStatus)} />
              <RunEquipmentTimePanel projectId={projectId} runId={run.productionRunId} open={isRunOpen(run.runStatus)} />
              <RunLaborPanel projectId={projectId} runId={run.productionRunId} open={isRunOpen(run.runStatus)} />
              <RunLaborCost projectId={projectId} runId={run.productionRunId} />
              <RunQualityPanel
                projectId={projectId}
                run={run}
                runItems={runItems}
                itemLabel={(itemId) => itemLabel.get(itemId) ?? itemId}
              />
            </div>
          </div>
        </>
      )}
    </div>
  )
}
