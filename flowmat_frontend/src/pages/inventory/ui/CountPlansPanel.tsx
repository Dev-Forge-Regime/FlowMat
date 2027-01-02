import { useState } from 'react'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useProjectMembersQuery } from '../../../entities/project/api/useProjectMembersQuery'
import { useStockPages } from '../../../entities/inventory/api/useInventoriesQuery'
import { useInventoryCountPlans, useCountPlanCommand, type CountPlanCommand, type CountPlanLine } from '../../../entities/inventory/api/useInventoryCountPlans'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { InventoryDto, ItemDto } from '../../../shared/types/api'
import { countPlanQuantity } from '../model/countPlanModel'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { t, nameOf } from '../../../shared/i18n/t'

export function CountPlansPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const plans = useInventoryCountPlans(projectId)
  const search = useSearchText()
  const [itemId, setItemId] = useState('')
  const stocks = useStockPages(projectId, { itemId, low: false, q: search.text })
  const found = stocks.data?.pages.flatMap((page) => page.items) ?? []
  const me = useCurrentUserQuery().data?.userId
  const members = useProjectMembersQuery(projectId)
  const role = members.data?.find((member) => member.userId === me && member.memberStatus === 'active')?.projectRole
  const canWrite = role === 'owner' || role === 'editor'
  const counters = (members.data ?? []).filter((member) => member.memberStatus === 'active')
  const command = useCountPlanCommand(projectId)
  const [selected, setSelected] = useState<InventoryDto[]>([])
  const [blind, setBlind] = useState(true)
  const [note, setNote] = useState('')
  const [active, setActive] = useState<string | null>(null)
  const [reviewBaseline, setReviewBaseline] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState<CountPlanCommand | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, { value: string; version: number }>>({})
  const locked = command.isPending || Boolean(unconfirmed)
  const plan = plans.data?.find((entry) => entry.planId === active)
  const dirty = plan?.lines.some((line) => {
    const draft = drafts[line.lineId]
    if (!draft) return false
    if (draft.version !== line.entryVersion) return true
    if (!draft.value.trim()) return line.countedQuantity !== null
    try { return countPlanQuantity(draft.value) !== line.countedQuantity } catch { return true }
  }) ?? false
  const label = (itemId: string) => {
    const item = items.find((entry) => entry.itemId === itemId)
    return item ? `${item.itemCode} · ${item.itemName}` : itemId
  }
  // What is chosen stays chosen, and seen, whatever is searched for next.
  const elsewhere = selected.filter((stock) => !found.some((one) => one.inventoryId === stock.inventoryId))
  const choice = (stock: InventoryDto) => {
    const chosen = selected.some((one) => one.inventoryId === stock.inventoryId)
    return <label key={stock.inventoryId} className="ui-block">
      <input type="checkbox" checked={chosen} disabled={!chosen && selected.length >= 500}
        onChange={(event) => setSelected((previous) => event.target.checked ? [...previous, stock]
          : previous.filter((one) => one.inventoryId !== stock.inventoryId))} />
      {label(stock.itemId)} · {stock.location ?? t('No location')}{stock.lotId ? ` · LOT ${stock.lotNo ?? stock.lotId}` : ''}
    </label>
  }
  async function run(input: CountPlanCommand) {
    if (command.isPending) return
    setMessage(null)
    try {
      const result = await command.mutateAsync(input)
      setUnconfirmed(null); setActive(result.planId)
      if (input.kind === 'record' || input.kind === 'recount') setDrafts((previous) => {
        const next = { ...previous }; delete next[input.lineId]; return next
      })
      if (input.kind === 'create') { setSelected([]); setNote(''); setReviewBaseline(false) }
      setMessage(result.status === 'submitted' ? t('Count plan submitted. Stock was updated once.') : t('Count plan saved.'))
    } catch (error) {
      const status = errorStatus(error)
      setUnconfirmed(status === null || status >= 500 ? input : null)
      setMessage(errorMessage(error, t('The count plan could not be saved.')))
    }
  }
  return <section aria-label={t('Count plans')}>
    <h2>{t('Count plans')}</h2>
    <p>{t('Start a plan before counting. If stock changes, only the affected rows must be counted again.')}</p>
    {plans.isLoading && <p>{t('Loading count plans...')}</p>}
    {plans.isError && <p role="alert">{errorMessage(plans.error)}</p>}
    {message && <p role={command.isError ? 'alert' : 'status'}>{message}</p>}
    {unconfirmed && <div role="alert">
      <p>{t('The result is unconfirmed. Inputs are locked until the original request is retried.')}</p>
      <button disabled={command.isPending} onClick={() => void run(unconfirmed)}>{t('Retry count plan request')}</button>
    </div>}
    {canWrite && <form onSubmit={(event) => {
      event.preventDefault()
      if (!locked && selected.length) void run({ kind: 'create', input: { projectId, requestId: crypto.randomUUID(), blind, note, inventoryIds: selected.map((stock) => stock.inventoryId).sort() } })
    }}>
      <fieldset disabled={locked || dirty}>
        <legend>{t('Start count plan')}</legend>
        <label><input type="checkbox" checked={blind} onChange={(event) => setBlind(event.target.checked)} />{t('Blind count')}</label>
        <label>{t('Plan note')}<input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></label>
        {stocks.isLoading && <p>{t('Loading stock records...')}</p>}
        {stocks.isError && <p role="alert">{errorMessage(stocks.error)}</p>}
        <div className="ui-wrap-row ui-follow">
          <SearchBox label={t('Search stock to count')} placeholder={t('place, LOT or item')} search={search} />
          <label className="ui-caption">{t('Item')} <select value={itemId} onChange={(event) => setItemId(event.target.value)}>
            <option value="">{t('All items')}</option>
            {items.map((item) => <option key={item.itemId} value={item.itemId}>{label(item.itemId)}</option>)}
          </select></label>
        </div>
        {found.map(choice)}
        {stocks.isSuccess && found.length === 0 && <p className="inspector-hint">{t('No stock records match.')}</p>}
        <MoreRows query={stocks} shown={found.length} oldestFirst />
        {elsewhere.length > 0 && <>
          <p className="ui-caption">{t('Also chosen, not in the list above: {count}', { count: elsewhere.length })}</p>
          {elsewhere.map(choice)}
        </>}
        <button disabled={!selected.length}>{t('Start plan ({count})', { count: selected.length })}</button>
      </fieldset>
    </form>}
    <label>{t('Open count plan')}<select value={active ?? ''} disabled={locked || dirty} onChange={(event) => { setActive(event.target.value || null); setMessage(null); setDrafts({}); setReviewBaseline(false) }}>
      <option value="">{t('Choose a plan')}</option>
      {(plans.data ?? []).map((entry) => <option key={entry.planId} value={entry.planId}>
        {entry.note || entry.planId} · {nameOf('countPlanStatus', entry.status)}{entry.assignedTo && entry.assignedTo === me ? ' ' + t('· yours') : ''}
      </option>)}
    </select></label>
    {plan && <div role="region" aria-label={t('Selected count plan')}>
      <h3>{plan.note || plan.planId}</h3>
      <p>{t('Status: {status}.', { status: nameOf('countPlanStatus', plan.status) })} {plan.blind ? t('Blind count: baseline quantities are hidden.') : t('Only the project owner may view baseline quantities.')}</p>
      {/* Who should count it (P9); they hear of it in the app. */}
      {canWrite && plan.status !== 'submitted'
        ? <label>{t('Assigned to')}<select value={plan.assignedTo ?? ''} disabled={locked}
          onChange={(event) => void run({ kind: 'assign', planId: plan.planId, input: { assignedTo: event.target.value || null } })}>
          <option value="">{t('No one')}</option>
          {counters.map((member) => <option key={member.userId} value={member.userId}>{member.userId}{member.userId === me ? ' ' + t('(me)') : ''}</option>)}
        </select></label>
        : <p>{t('Assigned to {name}.', { name: plan.assignedTo ?? t('no one') })}</p>}
      {plan.blind && role === 'owner' && <label><input type="checkbox" checked={reviewBaseline} onChange={(event) => setReviewBaseline(event.target.checked)} />{t('Review baseline quantities (owner)')}</label>}
      {dirty && <p>{t('Save each changed measurement before submitting.')} <button disabled={locked} onClick={() => setDrafts({})}>{t('Discard unsaved measurements')}</button></p>}
      {plan.lines.map((line) => <CountPlanRow key={`${plan.planId}:${line.lineId}:${line.entryVersion}`} line={line}
        label={label(line.itemId)} baselineVisible={role === 'owner' && (!plan.blind || reviewBaseline)} disabled={locked || !canWrite || plan.status === 'submitted'}
        value={drafts[line.lineId]?.value ?? (line.countedQuantity === null ? '' : String(line.countedQuantity))}
        change={(value) => setDrafts((previous) => ({ ...previous, [line.lineId]: { value, version: previous[line.lineId]?.version ?? line.entryVersion } }))}
        record={(quantity) => void run({ kind: 'record', planId: plan.planId, lineId: line.lineId, input: { expectedEntryVersion: drafts[line.lineId]?.version ?? line.entryVersion, countedQuantity: quantity } })}
        recount={() => void run({ kind: 'recount', planId: plan.planId, lineId: line.lineId })} />)}
      {canWrite && plan.status !== 'submitted' && <button disabled={locked || dirty || plan.lines.some((line) => line.countedQuantity === null || line.requiresRecount)}
        onClick={() => void run({ kind: 'submit', planId: plan.planId })}>{t('Submit count plan')}</button>}
      {plan.status === 'submitted' && <p>{t('Submitted by {name}. Count reference: {id}', { name: plan.submittedBy ?? '', id: plan.countId ?? '' })}</p>}
    </div>}
  </section>
}

function CountPlanRow({ line, label, baselineVisible, disabled, value, change, record, recount }: {
  line: CountPlanLine; label: string; baselineVisible: boolean; disabled: boolean
  value: string; change: (value: string) => void; record: (quantity: number) => void; recount: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  return <form aria-label={t('Count {label}', { label })} onSubmit={(event) => {
    event.preventDefault()
    if (disabled || line.requiresRecount) return
    try { const quantity = countPlanQuantity(value); setError(null); record(quantity) }
    catch (failure) { setError(errorMessage(failure)) }
  }} className="ui-wrap-row ui-ruled ui-ruled--line">
    <span>{label} · {line.location ?? t('No location')}{line.lotId ? ` · LOT ${line.lotId}` : ''}</span>
    {baselineVisible && line.baselineQuantity !== null && <span>{t('Original baseline: {baseline} · Checkpoint: {checkpoint}', { baseline: formatQty(line.baselineQuantity), checkpoint: formatQty(line.checkpointQuantity) })}</span>}
    {line.requiresRecount && <strong>{t('Stock changed. Recount required.')}</strong>}
    <label>{t('Counted quantity')}<input type="text" inputMode="decimal" value={value} disabled={disabled || line.requiresRecount}
      onChange={(event) => change(event.target.value)} /></label>
    <button disabled={disabled || line.requiresRecount}>{t('Save measurement')}</button>
    {line.requiresRecount && <button type="button" disabled={disabled} onClick={recount}>{t('Start recount')}</button>}
    {line.countedQuantity !== null && <span>{t('Saved: {quantity}', { quantity: formatQty(line.countedQuantity) })} · {line.countedBy}</span>}
    {error && <span role="alert">{error}</span>}
  </form>
}
