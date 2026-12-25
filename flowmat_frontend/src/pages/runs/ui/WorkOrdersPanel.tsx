import { dateLocale } from '../../../shared/lib/dateLocale'
import { Fragment, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  useSaveWorkOrderMutation,
  useWorkOrderTransitionMutation,
  useProjectOpenWorkOrdersQuery,
  useWorkOrderPages,
  type WorkOrderTransition,
} from '../../../entities/production/api/useWorkOrders'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ItemDto, WorkflowDto, WorkOrderDto } from '../../../shared/types/api'
import { availableWorkOrderActions, isWorkOrderEditable, safeHttpUrl, workOrderProgress } from '../model/workOrderActions'
import { useBomBuildableQuery, useBomsQuery } from '../../../entities/bom/api/useBoms'
import { useEffectiveBomQuery } from '../../../entities/bom/api/useBomEffectivity'
import { useProjectTimeZone } from '../../../entities/project/api/useProjectTimeZone'
import { projectDay } from '../model/workOrderBomModel'
import { approvedRevision, optionalMaterials, zoneDay } from '../../inventory/model/bomModel'
import { ItemScanInput } from '../../inventory/ui/ItemScanInput'
import { pickableItems } from '../../inventory/model/itemStatusModel'
import { WorkOrderReadiness } from './WorkOrderReadiness'
import { WorkOrderWasteEstimate } from './WorkOrderWasteEstimate'
import { WorkOrderSetupComparison } from './WorkOrderSetupComparison'
import { WorkOrderRunningComparison } from './WorkOrderRunningComparison'
import { WorkOrderLaborComparison } from './WorkOrderLaborComparison'
import { WorkOrderLaborCost } from './WorkOrderLaborCost'
import { plannedSupply } from '../model/readinessModel'
import { WorkOrderEquipmentPicker } from './WorkOrderEquipmentPicker'
import { WorkOrderCrewPicker } from './WorkOrderCrewPicker'
import { WorkOrderPlanSuggestion } from './WorkOrderPlanSuggestion'
import { WorkOrderBatchPlan } from './WorkOrderBatchPlan'
import { WorkOrderAllocations } from './WorkOrderAllocations'
import { WorkOrderReschedule } from './WorkOrderReschedule'
import { useEquipmentQuery } from '../../../entities/catalog/api/useEquipment'
import { t, nameOf } from '../../../shared/i18n/t'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { StatusBadge } from '../../../shared/ui/StatusBadge'
import { dueState } from '../model/workOrderDue'
import { askConfirm } from '../../../shared/ui/ask'
import { EmptyState, LoadingState } from '../../../shared/ui/States'

const PRIORITIES = ['low', 'normal', 'high', 'urgent']

const ACTION_LABELS: Record<WorkOrderTransition, string> = {
  approve: 'Approve',
  cancel: 'Cancel',
  complete: 'Complete',
}

const ACTION_CONFIRM: Record<WorkOrderTransition, string> = {
  approve: 'Approve this work order? Draft fields are frozen; the owner can reschedule it with a reason. Runs can then start.',
  cancel: 'Cancel this work order? This cannot be undone.',
  complete: 'Mark this work order as completed?',
}

/** What the button that agrees says. */
const ACTION_NAME: Record<WorkOrderTransition, string> = {
  approve: 'Approve work order',
  cancel: 'Cancel work order',
  complete: 'Complete work order',
}


interface OrderForm {
  workOrderTitle: string
  workflowId: string
  targetItemId: string
  bomId: string
  targetQuantity: string
  priority: string
  plannedStartAt: string
  plannedEndAt: string
  dueDate: string
  instruction: string
  instructionUrl: string
  /** Optional BOM materials the order takes, by item (ADR-033). */
  optionalItemIds: string[]
}

const EMPTY_FORM: OrderForm = {
  workOrderTitle: '',
  workflowId: '',
  targetItemId: '',
  bomId: '',
  targetQuantity: '',
  priority: 'normal',
  plannedStartAt: '',
  plannedEndAt: '',
  dueDate: '',
  instruction: '',
  instructionUrl: '',
  optionalItemIds: [],
}

/** "2026-10-01T09:00" (datetime-local, local time) <-> ISO instant for the API. */
function toIso(local: string): string | undefined {
  return local ? new Date(local).toISOString() : undefined
}

function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  const offsetMs = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16)
}

function formatDate(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'short', timeStyle: 'short' }) : '-'
}

export function WorkOrdersPanel({
  projectId,
  workflows,
  items,
}: {
  projectId: string
  workflows: WorkflowDto[]
  items: ItemDto[]
}) {
  const [scheduleFor, setScheduleFor] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const search = useSearchText()
  const ordersQuery = useWorkOrderPages(projectId, { status, q: search.text })
  const openQuery = useProjectOpenWorkOrdersQuery(projectId)
  const saveMutation = useSaveWorkOrderMutation(projectId)
  const transitionMutation = useWorkOrderTransitionMutation(projectId)

  const [editing, setEditing] = useState<WorkOrderDto | null>(null)
  const [form, setForm] = useState<OrderForm>(EMPTY_FORM)
  // The form as last rendered, so a save that ends can tell whether anything was typed while it waited.
  const latestForm = useRef(form)
  latestForm.current = form
  // Whether the user chose the BOM in this form; one they did not choose follows the planned start.
  const [bomPicked, setBomPicked] = useState(false)
  const [readinessFor, setReadinessFor] = useState<string | null>(null)
  // Why the form was filled in for a short sub-assembly: an order's readiness, or open work order needs.
  const [madeFor, setMadeFor] = useState<string | null>(null)
  // Open work order needs (Stock tab) send a short sub-assembly as ?make=&quantity= (docs/domain/multi-level-bom.md).
  const [searchParams] = useSearchParams()
  const makeItemId = searchParams.get('make')
  const [madeFrom, setMadeFrom] = useState<string | null>(null)

  const orders = ordersQuery.data?.pages.flatMap((page) => page.items) ?? []
  const openOrders = openQuery.data ?? []
  const itemLabel = useMemo(() => new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`])), [items])
  const itemCode = useMemo(() => new Map(items.map((item) => [item.itemId, item.itemCode])), [items])
  const workflowLabel = useMemo(() => new Map(workflows.map((wf) => [wf.workflowId, wf.workflowName])), [workflows])
  const equipmentList = useEquipmentQuery(projectId).data
  const equipmentCode = useMemo(
    () => new Map((equipmentList ?? []).map((one) => [one.equipmentId, one.equipmentCode ?? one.equipmentName])),
    [equipmentList],
  )
  const bomsQuery = useBomsQuery(projectId)
  // The same list from render to render until the query changes, so the makeable set is not redone each time.
  const boms = useMemo(() => bomsQuery.data ?? [], [bomsQuery.data])
  const bomsLoaded = bomsQuery.isSuccess
  const bomById = new Map(boms.map((bom) => [bom.bomId, bom]))
  // Retired revisions can no longer be chosen; draft / pending ones can, but must be approved before the order is.
  const bomChoices = boms.filter((bom) => bom.targetItemId === form.targetItemId && bom.bomStatus !== 'retired')
  const chosenBom = form.bomId ? bomById.get(form.bomId) : undefined
  // With approved revisions, a work order without a chosen BOM gets the one effective on its planned start's project day.
  const hasApproved = bomChoices.some((bom) => bom.bomStatus === 'approved')
  const timeZone = useProjectTimeZone(projectId).query.data?.timeZone
  const plannedDay = projectDay(form.plannedStartAt, timeZone)
  const effectiveBom = useEffectiveBomQuery(projectId, form.targetItemId, !form.bomId && hasApproved ? plannedDay : '')
  // The revision the order will plan from: the chosen one, else the one effective on the planned start (ADR-033 decision 9).
  const planningBom = chosenBom ?? (effectiveBom.data?.bomId ? bomById.get(effectiveBom.data.bomId) : undefined)
  const optionalChoices = optionalMaterials(planningBom)
  // What usable stock could make with the chosen BOM, so a quantity beyond it shows before approving.
  const canMake = useBomBuildableQuery(projectId, form.bomId || null).data

  if (makeItemId && makeItemId !== madeFrom && bomsLoaded) {
    const made = items.find((item) => item.itemId === makeItemId)
    if (made) {
      setMadeFrom(makeItemId)
      setEditing(null)
      setBomPicked(false)
      setForm({
        ...EMPTY_FORM,
        workOrderTitle: t('{itemCode} for open work orders', { itemCode: made.itemCode }),
        targetItemId: made.itemId,
        bomId: approvedRevision(boms, made.itemId, zoneDay(timeZone))?.bomId ?? '',
        targetQuantity: searchParams.get('quantity') ?? '',
      })
      setMadeFor(t('Filled in from open work order needs: what stock and open orders leave short. Check it, then create.'))
    }
  }

  const makeable = useMemo(
    () => new Set(boms.filter((bom) => bom.bomStatus === 'approved').map((bom) => bom.targetItemId)),
    [boms],
  )

  /** A short sub-assembly as a new work order, done before the order it is for starts (docs/domain/multi-level-bom.md). */
  function makeSubAssembly(order: WorkOrderDto, material: { itemId: string; itemCode: string }, quantity: number) {
    setEditing(null)
    setBomPicked(false)
    saveMutation.reset()
    setForm({
      ...EMPTY_FORM,
      workOrderTitle: t('{itemCode} for {number}', { itemCode: material.itemCode, number: order.workOrderNumber }),
      targetItemId: material.itemId,
      bomId: approvedRevision(boms, material.itemId, zoneDay(timeZone))?.bomId ?? '',
      targetQuantity: String(quantity),
      plannedEndAt: toLocalInput(order.plannedStartAt),
    })
    setMadeFor(t('Filled in from {number}\'s readiness to make what it is short of before it starts. Check it, then create.', { number: order.workOrderNumber }))
  }

  function selectTargetItem(targetItemId: string) {
    setBomPicked(false)
    setForm((f) => ({ ...f, targetItemId, bomId: f.plannedStartAt ? '' : approvedRevision(boms, targetItemId, zoneDay(timeZone))?.bomId ?? '' }))
  }

  /**
   * A BOM the user did not choose follows the planned start: with one, the server picks the revision effective on its
   * project day; without one, the approved revision is filled in as before (docs/domain/multi-level-bom.md).
   */
  function changePlannedStart(plannedStartAt: string) {
    setForm((f) => {
      const current = f.bomId ? bomById.get(f.bomId) : undefined
      if (bomPicked || !f.targetItemId || (current && current.bomStatus !== 'approved')) return { ...f, plannedStartAt }
      return { ...f, plannedStartAt, bomId: plannedStartAt ? '' : approvedRevision(boms, f.targetItemId, zoneDay(timeZone))?.bomId ?? '' }
    })
  }

  function resetForm() {
    setEditing(null)
    setBomPicked(false)
    setForm(EMPTY_FORM)
    setMadeFor(null)
    saveMutation.reset()
  }

  function startEdit(order: WorkOrderDto) {
    setEditing(order)
    setBomPicked(false)
    setForm({
      workOrderTitle: order.workOrderTitle,
      workflowId: order.workflowId ?? '',
      targetItemId: order.targetItemId ?? '',
      bomId: order.bomId ?? '',
      targetQuantity: order.targetQuantity !== null ? String(order.targetQuantity) : '',
      priority: order.priority,
      plannedStartAt: toLocalInput(order.plannedStartAt),
      plannedEndAt: toLocalInput(order.plannedEndAt),
      dueDate: order.dueDate ?? '',
      instruction: order.instruction ?? '',
      instructionUrl: order.instructionUrl ?? '',
      optionalItemIds: order.optionalItemIds ?? [],
    })
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const submitted = form
    try {
      await saveMutation.mutateAsync({
        workOrderId: editing?.workOrderId,
        workOrderTitle: form.workOrderTitle.trim(),
        workflowId: form.workflowId || undefined,
        targetItemId: form.targetItemId || undefined,
        bomId: form.bomId || undefined,
        targetQuantity: form.targetQuantity === '' ? undefined : Number(form.targetQuantity),
        priority: form.priority,
        plannedStartAt: toIso(form.plannedStartAt),
        plannedEndAt: toIso(form.plannedEndAt),
        dueDate: form.dueDate || undefined,
        expectedVersion: editing?.version,
        instruction: form.instruction.trim() || undefined,
        instructionUrl: form.instructionUrl.trim() || undefined,
        // Only picks the planning revision offers; without a known revision the picks are left as they are.
        optionalItemIds: planningBom
          ? form.optionalItemIds.filter((itemId) => optionalChoices.some((choice) => choice.childItemId === itemId))
          : undefined,
      })
      // What was typed while this saved is the next draft: it stays, for the same order when one was being edited.
      if (latestForm.current === submitted) resetForm()
    } catch {
      // Surfaced through saveMutation.error below the form.
    }
  }

  async function runAction(order: WorkOrderDto, action: WorkOrderTransition) {
    if (!await askConfirm({ message: `${order.workOrderNumber}: ${t(ACTION_CONFIRM[action])}`, action: t(ACTION_NAME[action]),
      danger: action === 'cancel' })) return
    transitionMutation.mutate(
      { workOrderId: order.workOrderId, action },
      {
        onSuccess: () => {
          if (editing?.workOrderId === order.workOrderId) resetForm()
        },
      },
    )
  }

  return (
    <div className="ui-split ui-split--side-340 wo-layout">
      <section className="wo-orders">
        <label className="ui-caption">{t('Status')}{' '}
          <select aria-label={t('Work order status')} value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">{t('all')}</option>
            {(['draft', 'approved', 'in_progress', 'completed', 'cancelled'] as const).map((one) => <option key={one} value={one}>{nameOf('workOrderStatus', one.replace('_', ' '))}</option>)}
          </select>
        </label>{' '}
        <SearchBox label={t('Search work orders')} placeholder={t('number or title')} search={search} />
        {ordersQuery.isLoading && <LoadingState message={t('Loading work orders...')} />}
        {ordersQuery.isError && (
          <p className="ui-danger">{errorMessage(ordersQuery.error, t('Failed to load work orders.'))}</p>
        )}
        {ordersQuery.isSuccess && orders.length === 0 && (status || search.text
          ? <EmptyState message={t('No work orders match.')}>
            <button type="button" onClick={() => { setStatus(''); search.clear() }}>{t('Clear the filter')}</button>
          </EmptyState>
          : <EmptyState message={t('No work orders yet. Create a draft, have the project owner approve it, then start runs against it.')} />
        )}
        {orders.length > 0 && (
          <table role="table" className="wo-list" data-width="full" data-density="cozy">
            <thead role="rowgroup">
              <tr role="row" className="ui-thead-row">
                <th role="columnheader">{nameOf('workOrderColumn', 'Order')}</th>
                <th role="columnheader">{t('Status')}</th>
                <th role="columnheader">{t('Target')}</th>
                <th role="columnheader">{t('Progress')}</th>
                <th role="columnheader">{t('Planned')}</th>
                <th role="columnheader"></th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {orders.map((order) => {
                const progress = workOrderProgress(order)
                return (
                  <Fragment key={order.workOrderId}>
                  <tr role="row" className={editing?.workOrderId === order.workOrderId ? 'ui-row ui-row--active' : 'ui-row'}>
                    <td role="cell">
                      <div><code>{order.workOrderNumber}</code></div>
                      <div>{order.workOrderTitle}</div>
                      {safeHttpUrl(order.instructionUrl) && (
                        <a
                          href={safeHttpUrl(order.instructionUrl) ?? undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ui-tiny"
                        >
                          {t('Work instruction')} ↗
                        </a>
                      )}
                      <div className="ui-meta--tiny">
                        {order.priority !== 'normal' && <strong>{nameOf('priority', order.priority)} · </strong>}
                        {order.workflowId ? workflowLabel.get(order.workflowId) ?? order.workflowId : t('any workflow')}
                      </div>
                    </td>
                    <td role="cell" data-label={t('Status')}>
                      <StatusBadge kind="workOrder" status={order.workOrderStatus} />
                    </td>
                    <td role="cell" className="ui-dim8" data-label={t('Target')}>
                      <div>{order.targetItemId ? itemLabel.get(order.targetItemId) ?? order.targetItemId : '-'}</div>
                      <div className="ui-tiny-dim">
                        {formatQty(order.targetQuantity)}
                        {order.bomId && ` · BOM ${bomById.get(order.bomId) ? `v${bomById.get(order.bomId)!.bomVersion}` : ''}`}
                        {(order.optionalItemIds ?? []).length > 0
                          && ` · ${t('with {materials}', { materials: (order.optionalItemIds ?? []).map((id) => itemCode.get(id) ?? id).join(', ') })}`}
                      </div>
                    </td>
                    <td role="cell" className="ui-td--min110" data-label={t('Progress')}>
                      <div className="ui-caption">
                        {t('{quantity} produced · {count} run(s)', { quantity: formatQty(order.producedQuantity), count: order.runCount })}
                      </div>
                      {progress !== null && (
                        <div className="ui-bar">
                          <div
                            style={{
                              width: `${progress}%`,
                              background: progress >= 100 ? 'var(--success)' : 'var(--accent)',
                            }}
                          />
                        </div>
                      )}
                    </td>
                    <td role="cell" className="ui-td--small-dim" data-label={t('Planned')}>
                      <div>{formatDate(order.plannedStartAt)}</div>
                      <div>→ {formatDate(order.plannedEndAt)}</div>
                      <DueMark order={order} timeZone={timeZone} />
                      {order.equipmentId && <div>{t('on {equipment}', { equipment: equipmentCode.get(order.equipmentId) ?? order.equipmentId })}</div>}
                    </td>
                    <td role="cell" className="wo-actions">
                      <button type="button" aria-expanded={scheduleFor === order.workOrderId}
                        onClick={() => setScheduleFor((current) => current === order.workOrderId ? null : order.workOrderId)}
                        data-act="gap">{t('Schedule')}</button>
                      {isWorkOrderEditable(order.workOrderStatus) && (
                        <button type="button" onClick={() => startEdit(order)} data-act="gap">
                          {t('Edit')}
                        </button>
                      )}
                      {availableWorkOrderActions(order.workOrderStatus).map((action) => (
                        <button
                          key={action}
                          type="button"
                          onClick={() => runAction(order, action)}
                          disabled={transitionMutation.isPending}
                          data-act="gap"
                          data-tone={action === 'cancel' ? 'danger' : undefined}
                        >
                          {t(ACTION_LABELS[action])}
                        </button>
                      ))}
                      {order.workOrderStatus !== 'completed' && order.workOrderStatus !== 'cancelled' && (
                        <button
                          type="button"
                          aria-expanded={readinessFor === order.workOrderId}
                          onClick={() => setReadinessFor((current) => (current === order.workOrderId ? null : order.workOrderId))}
                          data-act="end"
                        >
                          {t('Readiness')}
                        </button>
                      )}
                    </td>
                  </tr>
                  {scheduleFor === order.workOrderId && (
                    <tr role="row"><td role="cell" colSpan={6} className="ui-td--active">
                      <WorkOrderReschedule key={order.workOrderId} order={order} projectId={projectId} />
                    </td></tr>
                  )}
                  {readinessFor === order.workOrderId && (
                    <tr role="row" className="ui-row">
                      <td role="cell" colSpan={6} className="ui-td--active">
                        <WorkOrderEquipmentPicker order={order} projectId={projectId} />
                        <WorkOrderCrewPicker order={order} projectId={projectId} />
                        <WorkOrderPlanSuggestion order={order} projectId={projectId} />
                        <WorkOrderReadiness workOrderId={order.workOrderId} makeable={openQuery.isSuccess ? makeable : undefined}
                          planned={plannedSupply(openOrders, order.workOrderId)}
                          onMake={(material, quantity) => makeSubAssembly(order, material, quantity)} />
                        <WorkOrderAllocations order={order} projectId={projectId} />
                        <WorkOrderWasteEstimate workOrderId={order.workOrderId} />
                        <WorkOrderSetupComparison workOrderId={order.workOrderId} />
                        <WorkOrderRunningComparison workOrderId={order.workOrderId} />
                        <WorkOrderLaborComparison workOrderId={order.workOrderId} workflowId={order.workflowId ?? undefined}
                          planOpen={order.workOrderStatus !== 'completed' && order.workOrderStatus !== 'cancelled'} />
                        <WorkOrderLaborCost projectId={projectId} workOrderId={order.workOrderId} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
        {transitionMutation.isError && (
          <p className="ui-danger ui-caption">
            {errorMessage(transitionMutation.error, t('Failed to update work order.'))}
          </p>
        )}
        <MoreRows query={ordersQuery} shown={orders.length} />
        {openQuery.isError && <p className="ui-danger ui-caption">{t('Could not load the open work orders.')}</p>}
        <WorkOrderBatchPlan projectId={projectId} orders={openOrders} />
      </section>

      <section className="ui-panel">
        <h3 className="ui-mt0">{editing ? t('Edit {number}', { number: editing.workOrderNumber }) : t('New Work Order')}</h3>
        {madeFor && !editing && (
          <p role="note" className="inspector-hint ui-mt0">
            {madeFor}
          </p>
        )}
        <form onSubmit={(e) => void handleSubmit(e)} className="ui-stack">
          <label className="ui-field">
            <span>{t('Title *')}</span>
            <input
              value={form.workOrderTitle}
              onChange={(e) => setForm((f) => ({ ...f, workOrderTitle: e.target.value }))}
              placeholder={t('e.g. October batch — widget A')}
              required
            />
          </label>
          <label className="ui-field">
            <span>{t('Workflow')}</span>
            <select value={form.workflowId} onChange={(e) => setForm((f) => ({ ...f, workflowId: e.target.value }))}>
              <option value="">{t('Any workflow')}</option>
              {workflows.map((wf) => <option key={wf.workflowId} value={wf.workflowId}>{wf.workflowName}</option>)}
            </select>
          </label>
          <ItemScanInput items={pickableItems(items)} onPick={(item) => selectTargetItem(item.itemId)} />
          <div className="ui-cols-100">
            <label className="ui-field">
              <span>{t('Target item')}</span>
              <select aria-label={t('Target item')} value={form.targetItemId} onChange={(e) => selectTargetItem(e.target.value)}>
                <option value="">{t('None')}</option>
                {pickableItems(items, form.targetItemId).map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
              </select>
            </label>
            <label className="ui-field">
              <span>{t('Quantity')}</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form.targetQuantity}
                onChange={(e) => setForm((f) => ({ ...f, targetQuantity: e.target.value }))}
              />
            </label>
          </div>
          {form.targetItemId && (
            <label className="ui-field">
              <span>{t('BOM')}</span>
              <select
                aria-label={t('BOM')}
                value={form.bomId}
                onChange={(e) => {
                  setBomPicked(true)
                  setForm((f) => ({ ...f, bomId: e.target.value }))
                }}
              >
                <option value="">{hasApproved ? t('Select by planned start') : t('None — record materials by hand')}</option>
                {bomChoices.map((bom) => (
                  <option key={bom.bomId} value={bom.bomId}>
                    {bom.bomName} v{bom.bomVersion} ({nameOf('bomStatus', bom.bomStatus.replace('_', ' '))})
                  </option>
                ))}
              </select>
              {chosenBom && chosenBom.bomStatus !== 'approved' && (
                <span className="ui-tiny ui-warning">
                  {t('This BOM is {status}; approve it before approving the work order.', { status: nameOf('bomStatus', chosenBom.bomStatus.replace('_', ' ')) })}
                </span>
              )}
              {!form.bomId && hasApproved && (
                <span className="ui-tiny-dim">
                  {t('The server selects the approved revision for the planned start in the project time zone.')}
                  {!form.plannedStartAt && ` ${t('Set a planned start or pick a revision; without either the order has no BOM.')}`}
                </span>
              )}
              {!form.bomId && hasApproved && plannedDay && effectiveBom.data?.bomId && (
                <span data-testid="work-order-effective-bom" className="ui-tiny">
                  {t('On {day} ({timeZone}) that is v{version}.', { day: plannedDay, timeZone: timeZone ?? '', version: effectiveBom.data.bomVersion ?? '' })}
                </span>
              )}
              {!form.bomId && hasApproved && plannedDay && effectiveBom.isError && (
                <span className="ui-tiny ui-warning">
                  {errorMessage(effectiveBom.error, t('No approved revision covers this day.'))}
                </span>
              )}
              {bomChoices.length === 0 && (
                <span className="ui-meta--tiny">{t('No BOM for this item yet. Create one on the Inventory → BOMs tab.')}</span>
              )}
              {canMake && canMake.bomId === form.bomId && canMake.buildable != null && (
                <span
                  data-testid="work-order-can-make"
                  className="ui-tiny"
                  style={{
                    color: Number(form.targetQuantity) > Number(canMake.buildable) ? 'var(--warning)' : undefined,
                    opacity: Number(form.targetQuantity) > Number(canMake.buildable) ? 1 : 0.7,
                  }}
                >
                  {t('Stock can make {quantity} {unit} now', { quantity: formatQty(canMake.buildable), unit: nameOf('unit', canMake.targetUnit ?? '') })}
                  {canMake.limitingItemId ? ` ${t('({limitingItemId} runs out first)', { limitingItemId: itemLabel.get(canMake.limitingItemId) ?? canMake.limitingItemId })}` : ''}
                  {Number(form.targetQuantity) > Number(canMake.buildable) ? t('; the rest needs more material.') : '.'}
                </span>
              )}
            </label>
          )}
          {optionalChoices.length > 0 && (
            <fieldset aria-label={t('Optional materials')} className="ui-bare-group">
              <span>{t('Optional materials')}</span>
              {optionalChoices.map((choice) => (
                <label key={choice.bomLineId} className="ui-inline--caption">
                  <input
                    type="checkbox"
                    checked={form.optionalItemIds.includes(choice.childItemId)}
                    onChange={(e) => setForm((f) => ({
                      ...f,
                      optionalItemIds: e.target.checked
                        ? [...f.optionalItemIds, choice.childItemId]
                        : f.optionalItemIds.filter((itemId) => itemId !== choice.childItemId),
                    }))}
                  />
                  {t('Take {item} ({quantity} {unit} a batch)', { item: itemLabel.get(choice.childItemId) ?? choice.childItemId, quantity: formatQty(choice.quantity), unit: nameOf('unit', choice.unit) })}
                </label>
              ))}
            </fieldset>
          )}
          <label className="ui-field">
            <span>{t('Priority')}</span>
            <select value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
              {PRIORITIES.map((priority) => <option key={priority} value={priority}>{nameOf('priority', priority)}</option>)}
            </select>
          </label>
          <div className="ui-cols-2">
            <label className="ui-field">
              <span>{t('Planned start')}</span>
              <input
                type="datetime-local"
                value={form.plannedStartAt}
                onChange={(e) => changePlannedStart(e.target.value)}
              />
            </label>
            <label className="ui-field">
              <span>{t('Planned end')}</span>
              <input
                type="datetime-local"
                value={form.plannedEndAt}
                onChange={(e) => setForm((f) => ({ ...f, plannedEndAt: e.target.value }))}
              />
            </label>
          </div>
          <label className="ui-field">
            <span>{t('Due date')}</span>
            <input
              type="date"
              value={form.dueDate}
              onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
            />
          </label>
          <label className="ui-field">
            <span>{t('Instruction')}</span>
            <textarea
              rows={3}
              value={form.instruction}
              onChange={(e) => setForm((f) => ({ ...f, instruction: e.target.value }))}
            />
          </label>
          <label className="ui-field">
            <span>{t('Instruction link')}</span>
            <input
              type="url"
              value={form.instructionUrl}
              maxLength={255}
              placeholder={t('https://… (work instruction PDF or page)')}
              onChange={(e) => setForm((f) => ({ ...f, instructionUrl: e.target.value }))}
            />
          </label>
          <div className="ui-actions">
            <button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? t('Saving...') : editing ? t('Save draft') : t('Create draft')}
            </button>
            {editing && (
              <button type="button" onClick={resetForm} data-tone="ghost">
                {t('Cancel')}
              </button>
            )}
          </div>
          {saveMutation.isError && (
            <p className="ui-danger ui-caption ui-flush">
              {errorMessage(saveMutation.error, t('Failed to save work order.'))}
            </p>
          )}
          <span className="ui-meta--tiny">
            {t('Drafts are editable. The project owner approves; the first run started against an approved order puts it in progress.')}
          </span>
        </form>
      </section>
    </div>
  )
}

/** The due date and whether the order is late by it, not by its planned end (MES-1); nothing without a due date. */
function DueMark({ order, timeZone }: { order: WorkOrderDto; timeZone: string | null | undefined }) {
  const state = dueState(order, timeZone)
  if (!state || !order.dueDate) return null
  const text = state === 'late' ? t('Late: due {date}', { date: order.dueDate })
    : state === 'endsLate' ? t('Ends after due {date}', { date: order.dueDate })
    : t('Due {date}', { date: order.dueDate })
  return (
    <div style={state === 'onTime' ? undefined : { color: 'var(--danger)', fontWeight: 600, opacity: 1 }}>{text}</div>
  )
}
