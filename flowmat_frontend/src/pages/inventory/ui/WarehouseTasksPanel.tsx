import { useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStockRecordQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import {
  useWarehouseTaskMutations,
  useWarehouseTaskPages,
  useWarehouseTasksQuery,
  type WarehouseTaskCompletionInput,
  type WarehouseTaskStatus,
} from '../../../entities/inventory/api/useWarehouseTasks'
import { useProjectOpenWorkOrdersQuery } from '../../../entities/production/api/useWorkOrders'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useProjectMembersQuery } from '../../../entities/project/api/useProjectMembersQuery'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { InventoryDto, ItemDto } from '../../../shared/types/api'
import {
  EMPTY_PICK,
  EMPTY_PUTAWAY,
  assigneeChoices,
  freeToMove,
  movableRecords,
  partQuantity,
  pickPayload,
  pickableOrders,
  putawayPayload,
  scannerTasks,
  shortageText,
  taskCompletionInput,
} from '../model/warehouseTaskModel'
import { LOCATION_OPTIONS_ID, LocationOptions } from './LocationOptions'
import { StockPicker } from '../../../entities/inventory/ui/StockPicker'
import { TaskScan } from './TaskScan'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { t, nameOf } from '../../../shared/i18n/t'

const STATUS_FILTERS: { value: WarehouseTaskStatus | ''; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: '', label: 'All' },
  { value: 'done', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' },
]

/**
 * Putaway and pick tasks (docs/domain/warehouse-task.md): plan moves of stock to a place, then do them one by one; doing
 * a task records an ordinary transfer. A pick list plans picks to a staging place for a work order's materials or for
 * given items, first-expiring LOTs first.
 */
export function WarehouseTasksPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const [status, setStatus] = useState<WarehouseTaskStatus | ''>('open')
  const openQuery = useWarehouseTasksQuery(projectId, 'open')
  const workOrdersQuery = useProjectOpenWorkOrdersQuery(projectId)
  const { create, pickList, complete, cancel, assign } = useWarehouseTaskMutations(projectId)
  // Who does a task (W7): the signed-in user and the project's members can be given open tasks.
  const me = useCurrentUserQuery().data?.userId ?? null
  const members = useProjectMembersQuery(projectId).data ?? []
  const [assignee, setAssignee] = useState<'anyone' | 'me' | 'nobody'>('anyone')
  const search = useSearchText()
  // Mine cannot be asked for before it is known who is signed in.
  const tasksQuery = useWarehouseTaskPages(assignee === 'me' && !me ? '' : projectId,
    { status, assignedTo: assignee === 'me' ? me ?? '' : '', unassigned: assignee === 'nobody', q: search.text })
  const [putaway, setPutaway] = useState(EMPTY_PUTAWAY)
  // As it was when chosen; read again by itself, so that what is free follows the stock.
  const [picked, setPicked] = useState<InventoryDto | null>(null)
  const pickedNow = useStockRecordQuery(projectId, putaway.inventoryId || null, picked ?? undefined).data
  const [putawayError, setPutawayError] = useState<string | null>(null)
  const [pick, setPick] = useState(EMPTY_PICK)
  const [pickError, setPickError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  // Reopening starts a new intention; a refresh after a lost response must not rebase the existing form.
  const [parting, setParting] = useState<WarehouseTaskCompletionInput | null>(null)
  const [partText, setPartText] = useState('')
  const [partError, setPartError] = useState<string | null>(null)
  // A handheld's view (W9) is ?view=scanner on the Tasks tab, so a device can keep it as a bookmark.
  const [searchParams, setSearchParams] = useSearchParams()
  const scanner = searchParams.get('view') === 'scanner'

  const itemLabel = useMemo(() => {
    const byId = new Map(items.map((item) => [item.itemId, item.itemCode]))
    return (itemId: string) => byId.get(itemId) ?? itemId
  }, [items])
  const openTasks = openQuery.data ?? []
  const selected = movableRecords(pickedNow ? [pickedNow] : [], openTasks, itemLabel)[0] as InventoryDto | undefined
  const free = selected ? freeToMove(selected, openTasks) : 0
  const orders = pickableOrders(workOrdersQuery.data ?? [])
  const tasks = tasksQuery.data?.pages.flatMap((page) => page.items) ?? []
  const rowError = complete.isError ? errorMessage(complete.error) : cancel.isError ? errorMessage(cancel.error)
    : assign.isError ? errorMessage(assign.error) : null

  function submitPutaway(event: FormEvent) {
    event.preventDefault()
    const payload = putawayPayload(putaway, selected, free)
    setPutawayError(payload.error)
    const submitted = putaway
    if (payload.input) create.mutate(payload.input,
      { onSuccess: () => setPutaway((current) => current === submitted ? EMPTY_PUTAWAY : current) })
  }

  function submitPick(event: FormEvent) {
    event.preventDefault()
    const payload = pickPayload(pick)
    setPickError(payload.error)
    if (payload.input) pickList.mutate(payload.input)
  }

  function showScanner(on: boolean) {
    setSearchParams((params) => {
      const next = new URLSearchParams(params)
      if (on) next.set('view', 'scanner')
      else next.delete('view')
      return next
    })
  }

  if (scanner) {
    const mine = scannerTasks(openTasks, me)
    return (
      <section aria-label={t('Scanner view')} className="ui-scanner">
        <div className="ui-inline">
          <h2 className="ui-flush">{t('Tasks')}</h2>
          <button type="button" data-act="touch-end" onClick={() => showScanner(false)}>{t('Full view')}</button>
        </div>
        <TaskScan large tasks={openTasks} items={items} me={me} complete={(input) => complete.mutateAsync(input)} />
        {openQuery.isError && <p role="alert">{errorMessage(openQuery.error)}</p>}
        <h3>{t('My open tasks ({count})', { count: mine.length })}</h3>
        {mine.length === 0 ? (
          <p className="inspector-hint ui-flush">{t('No open task is given to you or to nobody.')}</p>
        ) : (
          <ul aria-label={t('My open tasks')} className="ui-nav-list">
            {mine.map((task) => (
              <li key={task.taskId} className="ui-scanner__task">
                <strong>{task.taskNo}</strong> · {nameOf('warehouseTaskType', task.taskType)}{task.assignedTo ? '' : ' ' + t('· not assigned')}
                <div>{formatQty(task.quantity)} {task.itemCode ?? task.itemId}{task.lotNo ? ` · LOT ${task.lotNo}` : ''}{task.allocationId && <div className="inspector-hint ui-nowrap-text">{t('Reserved for work order')}</div>}</div>
                <div>{task.fromLocation ?? '-'} → <strong>{task.toLocation}</strong></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    )
  }

  return (
    <div className="ui-sections">
      <LocationOptions projectId={projectId} />
      <section aria-label={t('Warehouse tasks')}>
        <h2 className="ui-heading--tight">{t('Tasks')}</h2>
        <p className="inspector-hint ui-mt0">
          {t('Plan putaways and picks, then do them one by one; doing a task moves the stock like Move to another place.')}
        </p>
        <select aria-label={t('Task status')} value={status} onChange={(event) => setStatus(event.target.value as WarehouseTaskStatus | '')}
          data-size="caption" data-gap="below-tight">
          {STATUS_FILTERS.map((filter) => <option key={filter.label} value={filter.value}>{filter.value ? nameOf('warehouseTaskStatus', filter.value) : t(filter.label)}</option>)}
        </select>{' '}
        <select aria-label={t('Assigned to')} value={assignee} onChange={(event) => setAssignee(event.target.value as typeof assignee)}
          data-size="caption" data-gap="below-tight">
          <option value="anyone">{t('Anyone\'s')}</option>
          <option value="me">{t('Mine')}</option>
          <option value="nobody">{t('Not assigned')}</option>
        </select>{' '}
        <SearchBox label={t('Search tasks')} placeholder={t('number, place, LOT or item')} search={search} />{' '}
        <button type="button" data-act="end" data-gap="below-tight" onClick={() => showScanner(true)}>{t('Scanner view')}</button>
        <TaskScan tasks={openTasks} items={items} me={me} complete={(input) => complete.mutateAsync(input)} />
        {tasksQuery.isError && <p role="alert">{errorMessage(tasksQuery.error)}</p>}
        {rowError && <p role="alert" className="ui-danger">{rowError}</p>}
        {tasksQuery.isSuccess && tasks.length === 0 && <p className="inspector-hint">{search.text ? t('No tasks match.') : status ? t('No tasks {status}.', { status: nameOf('warehouseTaskStatus', status) }) : t('No tasks.')}</p>}
        {tasks.length > 0 && (
          <div className="ui-scroll-x"><table aria-label={t('Task list')} data-width="full" data-gap="below">
            <thead><tr><th>{t('No.')}</th><th>{t('Kind')}</th><th>{t('Item')}</th><th className="num">{t('Qty')}</th><th>{t('From')}</th><th>{t('To')}</th><th>{t('Work order')}</th><th>{t('Assigned')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
            <tbody>{tasks.map((task) => (
              <tr key={task.taskId}>
                <td>{task.taskNo}</td>
                <td>{nameOf('warehouseTaskType', task.taskType)}</td>
                <td>{task.itemCode ?? itemLabel(task.itemId)}{task.lotNo && <div className="inspector-hint">{t('LOT {lot}', { lot: task.lotNo })}</div>}</td>
                <td className="num">{formatQty(task.quantity)}{task.allocationId && <div className="inspector-hint ui-nowrap-text">{t('Reserved for work order')}</div>}</td>
                <td>{task.fromLocation ?? '-'}</td>
                <td>{task.toLocation}</td>
                <td>{task.workOrderNumber ?? '-'}</td>
                <td>
                  {task.status === 'open' ? (
                    <select aria-label={t('Assignee of {taskNo}', { taskNo: task.taskNo })} value={task.assignedTo ?? ''} disabled={assign.isPending}
                      onChange={(event) => assign.mutate({ taskId: task.taskId, assignedTo: event.target.value || null })}>
                      <option value="">—</option>
                      {assigneeChoices(members, me, task.assignedTo).map((userId) => <option key={userId} value={userId}>{userId}</option>)}
                    </select>
                  ) : task.assignedTo ?? '-'}
                </td>
                <td>
                  {nameOf('warehouseTaskStatus', task.status)}
                  {task.cancelReason && <div className="inspector-hint">{task.cancelReason}</div>}
                  {task.note && <div className="inspector-hint">{task.note}</div>}
                </td>
                <td className="ui-nowrap-text">
                  {task.status === 'open' && cancelling !== task.taskId && parting?.taskId !== task.taskId && (
                    <>
                      <button type="button" disabled={complete.isPending} onClick={() => complete.mutate(taskCompletionInput(task))}>{t('Done')}</button>{' '}
                      <button type="button" onClick={() => { setParting(taskCompletionInput(task)); setPartText(''); setPartError(null) }}>{t('Part…')}</button>{' '}
                      <button type="button" onClick={() => { setCancelling(task.taskId); setReason('') }}>{t('Cancel')}</button>
                    </>
                  )}
                  {parting?.taskId === task.taskId && (
                    <form aria-label={t('Move part of {taskNo}', { taskNo: task.taskNo })} className="ui-chip-group" onSubmit={(event) => {
                      event.preventDefault()
                      const part = partQuantity(task, partText)
                      setPartError(part.error)
                      if (part.quantity !== null && parting) {
                        const submitted = parting
                        complete.mutate({ ...submitted, quantity: part.quantity }, {
                          onSuccess: () => setParting((current) => current === submitted ? null : current),
                        })
                      }
                    }}>
                      <input aria-label={t('Quantity moved')} type="number" min="0" step="any" value={partText} data-width="tiny"
                        onChange={(event) => {
                          setPartText(event.target.value)
                          // A newer draft keeps the same confirmation, but must survive an older response.
                          setParting((current) => current ? { ...current } : null)
                        }} />
                      <button type="submit" disabled={complete.isPending}>{t('Move')}</button>
                      <button type="button" onClick={() => setParting(null)}>{t('Back')}</button>
                      {partError && <span role="alert" className="ui-danger">{partError}</span>}
                    </form>
                  )}
                  {cancelling === task.taskId && (
                    <form aria-label={t('Cancel {taskNo}', { taskNo: task.taskNo })} className="ui-chip-group" onSubmit={(event) => {
                      event.preventDefault()
                      cancel.mutate({ taskId: task.taskId, reason }, { onSuccess: () => setCancelling(null) })
                    }}>
                      <input aria-label={t('Why cancel')} value={reason} maxLength={500} placeholder={t('why')} onChange={(event) => setReason(event.target.value)} />
                      <button type="submit" disabled={!reason.trim() || cancel.isPending}>{t('Cancel task')}</button>
                      <button type="button" onClick={() => setCancelling(null)}>{t('Back')}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <MoreRows query={tasksQuery} shown={tasks.length} />
      </section>

      <div className="ui-form-grid">
        <form aria-label={t('New putaway')} onSubmit={submitPutaway} className="ui-grid ui-small">
          <h3 className="ui-flush">{t('Putaway')}</h3>
          <StockPicker projectId={projectId} label={t('Stock record')} chosen={selected ?? null}
            onChoose={(record) => { setPicked(record); setPutaway({ ...putaway, inventoryId: record?.inventoryId ?? '' }) }}
            offered={(records) => movableRecords(records, openTasks, itemLabel)}
            optionText={(record) => `${itemLabel(record.itemId)}${record.lotNo ? ` · ${t('LOT {lot}', { lot: record.lotNo })}` : ''} · ${record.location ?? t('no location')} · ${
              t('{quantity} free', { quantity: formatQty(freeToMove(record, openTasks)) })}`} />
          <label className="ui-field">{t('Quantity')}
            <input inputMode="decimal" value={putaway.quantity} onChange={(event) => setPutaway({ ...putaway, quantity: event.target.value })} />
          </label>
          <label className="ui-field">{t('To')}
            <input list={LOCATION_OPTIONS_ID} maxLength={100} value={putaway.toLocation}
              onChange={(event) => setPutaway({ ...putaway, toLocation: event.target.value })} />
          </label>
          <label className="ui-field">{t('Note')}
            <input maxLength={500} value={putaway.note} onChange={(event) => setPutaway({ ...putaway, note: event.target.value })} />
          </label>
          {(putawayError ?? (create.isError ? errorMessage(create.error) : null)) && (
            <p role="alert" className="ui-danger ui-flush">{putawayError ?? errorMessage(create.error)}</p>
          )}
          <button type="submit" disabled={create.isPending}>{create.isPending ? t('Saving...') : t('Plan putaway')}</button>
        </form>

        <form aria-label={t('Pick list')} onSubmit={submitPick} className="ui-grid ui-small">
          <h3 className="ui-flush">{t('Pick list')}</h3>
          <div role="radiogroup" aria-label={t('Pick for')} className="ui-flex-12">
            <label><input type="radio" checked={pick.mode === 'order'} onChange={() => setPick({ ...pick, mode: 'order' })} /> {t('A work order')}</label>
            <label><input type="radio" checked={pick.mode === 'items'} onChange={() => setPick({ ...pick, mode: 'items' })} /> {t('Items')}</label>
          </div>
          {pick.mode === 'order' ? (
            <>
              <label className="ui-field">{t('Work order')}
                <select value={pick.workOrderId} onChange={(event) => setPick({ ...pick, workOrderId: event.target.value })}>
                  <option value="">{t('Choose...')}</option>
                  {orders.map((order) => (
                    <option key={order.workOrderId} value={order.workOrderId}>
                      {order.workOrderNumber} · {order.workOrderTitle} · {formatQty(order.targetQuantity ?? 0)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ui-field">{t('Quantity to pick for (empty: the whole order)')}
                <input inputMode="decimal" value={pick.quantity} onChange={(event) => setPick({ ...pick, quantity: event.target.value })} />
              </label>
            </>
          ) : (
            <fieldset className="ui-fieldset ui-grid">
              <legend className="ui-caption">{t('Items, in each item\'s stock unit')}</legend>
              {pick.lines.map((line, index) => (
                <div key={index} className="ui-pair ui-pair--fit">
                  <select aria-label={t('Item {index}', { index: index + 1 })} value={line.itemId} onChange={(event) => setPick({
                    ...pick, lines: pick.lines.map((one, at) => (at === index ? { ...one, itemId: event.target.value } : one)),
                  })}>
                    <option value="">{t('Choose...')}</option>
                    {items.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
                  </select>
                  <input aria-label={t('Quantity {index}', { index: index + 1 })} inputMode="decimal" value={line.quantity} onChange={(event) => setPick({
                    ...pick, lines: pick.lines.map((one, at) => (at === index ? { ...one, quantity: event.target.value } : one)),
                  })} />
                </div>
              ))}
              <button type="button" onClick={() => setPick({ ...pick, lines: [...pick.lines, { itemId: '', quantity: '' }] })}>{t('Add item')}</button>
            </fieldset>
          )}
          <label className="ui-field">{t('Pick to')}
            <input list={LOCATION_OPTIONS_ID} maxLength={100} value={pick.stagingLocation}
              onChange={(event) => setPick({ ...pick, stagingLocation: event.target.value })} />
          </label>
          {(pickError ?? (pickList.isError ? errorMessage(pickList.error) : null)) && (
            <p role="alert" className="ui-danger ui-flush">{pickError ?? errorMessage(pickList.error)}</p>
          )}
          <button type="submit" disabled={pickList.isPending}>{pickList.isPending ? t('Planning...') : t('Plan picks')}</button>
          {pickList.data && (
            <div role="status">
              <p className="ui-tight">
                {t(pickList.data.tasks.length === 1 ? '{count} pick planned.' : '{count} picks planned.', { count: pickList.data.tasks.length })}
                {shortageText(pickList.data.lines) && <span className="ui-warning"> {shortageText(pickList.data.lines)}</span>}
              </p>
              <table aria-label={t('Pick plan')} data-width="full" data-size="caption">
                <thead><tr><th>{t('Item')}</th><th className="num">{t('Needed')}</th><th className="num">{t('At place')}</th><th className="num">{t('Planned before')}</th><th className="num">{t('Planned now')}</th><th className="num">{t('Short')}</th></tr></thead>
                <tbody>{pickList.data.lines.map((line) => (
                  <tr key={line.itemId}>
                    <td>{line.itemCode}</td><td className="num">{formatQty(line.required)}</td><td className="num">{formatQty(line.atStaging)}</td>
                    <td className="num">{formatQty(line.alreadyPlanned)}</td><td className="num">{formatQty(line.plannedNow)}</td>
                    <td className="num" style={{ color: line.shortage > 0 ? 'var(--warning)' : undefined }}>{formatQty(line.shortage)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
