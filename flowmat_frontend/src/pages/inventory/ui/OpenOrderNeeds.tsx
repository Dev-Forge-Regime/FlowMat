import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useBomsQuery } from '../../../entities/bom/api/useBoms'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useMaterialRequirementsQuery } from '../../../entities/production/api/useMaterialRequirements'
import { useSaveWorkOrderMutation, useProjectOpenWorkOrdersQuery } from '../../../entities/production/api/useWorkOrders'
import { useOpenPurchaseOrdersQuery } from '../../../entities/purchasing/api/usePurchaseOrders'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { isActiveItem } from '../model/itemStatusModel'
import { arrivalsByItem, endDays, firstShort, startDays, type Arrival, type ShortFrom } from '../model/needsTimingModel'
import { needsDraftLines } from '../model/purchaseOrderModel'
import { leftAfterOrders, needLabel, needsCsv, packsFor, subAssemblyDrafts } from '../model/stockAlertModel'
import { zoneDay } from '../model/bomModel'
import { useProjectTimeZone } from '../../../entities/project/api/useProjectTimeZone'
import { useUsualSupplierDrafts } from './useUsualSupplierDrafts'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

/**
 * What open work orders still need (docs/domain/material-requirements.md): the materials short against usable stock
 * first, with the orders that need them, and what each has left after them against its safety stock. Short sub-assemblies
 * become draft work orders and short bought materials a draft purchase order (docs/domain/purchasing.md PO12). When each
 * material first runs short is told with the orders in planned start order and arrivals on their dates (PO25). Hidden when no
 * open order has a BOM.
 */
export function OpenOrderNeeds({ projectId }: { projectId: string }) {
  const needsQuery = useMaterialRequirementsQuery(projectId)
  const needs = needsQuery.data
  const itemById = new Map((useItemsQuery(projectId).data ?? []).map((item) => [item.itemId, item]))
  // BOMs are only fetched when a sub-assembly is short, to draft its orders (docs/domain/multi-level-bom.md); work orders also
  // when something is short or on order, and purchase orders when something is on order, to tell when it runs short (PO25).
  const shortMadeHere = (needs?.lines ?? []).some((line) => line.madeHere && line.shortage > 0)
  const anyOnOrder = (needs?.lines ?? []).some((line) => (line.onOrder ?? 0) > 0)
  const timing = anyOnOrder || (needs?.lines ?? []).some((line) => line.shortage > 0)
  const bomsQuery = useBomsQuery(shortMadeHere ? projectId : '')
  const ordersQuery = useProjectOpenWorkOrdersQuery(shortMadeHere || timing ? projectId : '')
  const purchasesQuery = useOpenPurchaseOrdersQuery(anyOnOrder ? projectId : '')
  const timeZone = useProjectTimeZone(projectId).query.data?.timeZone
  const saveOrder = useSaveWorkOrderMutation(projectId)
  const [drafted, setDrafted] = useState<{ error: boolean; text: string } | null>(null)
  const [drafting, setDrafting] = useState(false)
  const drafts = useUsualSupplierDrafts(projectId)
  const [bought, setBought] = useState<{ error: boolean; text: string } | null>(null)
  if (needsQuery.isError) {
    return <p className="ui-danger ui-caption">{errorMessage(needsQuery.error, t('Failed to add up open work orders.'))}</p>
  }
  if (!needs || (needs.orders === 0 && needs.problems.length === 0)) return null
  const short = needs.lines.filter((line) => line.shortage > 0)
  const planned = bomsQuery.isSuccess && ordersQuery.isSuccess
    ? subAssemblyDrafts(needs.lines, bomsQuery.data, ordersQuery.data, itemById, zoneDay(timeZone))
    : { drafts: [], skipped: [] }
  const after = new Map(needs.lines.map((line) => [line.itemId, leftAfterOrders(line, itemById.get(line.itemId)?.safetyStockQty)]))
  // Covered materials the orders take under their safety stock; the short ones are counted as short.
  const underSafety = needs.lines.filter((line) => line.shortage === 0 && (after.get(line.itemId)?.underSafety ?? 0) > 0)
  const buy = needsDraftLines(needs.lines, itemById)
  // Only once the orders, and what is on order, are in: a missing arrival is not to be taken for a late one.
  const timed = ordersQuery.isSuccess && (!anyOnOrder || purchasesQuery.isSuccess)
  const starts = timed ? startDays(ordersQuery.data, timeZone) : new Map<string, string | null>()
  const ends = timed ? endDays(ordersQuery.data, timeZone) : new Map<string, string | null>()
  const arrivals = timed && purchasesQuery.data ? arrivalsByItem(purchasesQuery.data) : new Map<string, Arrival[]>()
  const runsShort = new Map<string, ShortFrom | null>(timed
    ? needs.lines.map((line) => [line.itemId, firstShort(line, starts, arrivals.get(line.itemId) ?? [], ends)])
    : [])
  // Covered once everything on order is in, but short before it arrives.
  const tooLate = needs.lines.filter((line) => line.shortage === 0 && runsShort.get(line.itemId))

  /** The short bought materials as draft purchase orders, one per usual supplier, the rest for a supplier asked for (PO12, PO30). */
  function draftPurchaseOrder() {
    void drafts.draft(buy, 'For open work orders').then((result) => {
      if (result) setBought(result)
    })
  }

  /** Every short sub-assembly as a draft work order, one after another; stops at the first refusal. */
  async function draftAll() {
    const list = planned.drafts.map((one) => `${one.itemCode} ${formatQty(one.quantity)}`).join(', ')
    if (!await askConfirm({ message: t('Draft work orders for {list}? They count in these needs once approved.', { list }), action: t('Draft work orders') })) return
    setDrafting(true)
    const done: string[] = []
    try {
      for (const one of planned.drafts) {
        const order = await saveOrder.mutateAsync({
          workOrderTitle: `${one.itemCode} for open work orders`, targetItemId: one.itemId, targetQuantity: one.quantity, bomId: one.bomId,
        })
        done.push(`${order.workOrderNumber} (${one.itemCode} ${formatQty(one.quantity)})`)
      }
      setDrafted({ error: false, text: `Drafted ${done.join(', ')}. Approve them on Work Orders.` })
    } catch (error) {
      setDrafted({ error: true, text: `${done.length ? `Drafted ${done.join(', ')}; then: ` : ''}${errorMessage(error)}` })
    } finally {
      setDrafting(false)
    }
  }

  function download() {
    if (!needs) return
    const url = URL.createObjectURL(new Blob([needsCsv(needs.lines, itemById)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `work-order-needs-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section aria-label={t('Open work order needs')} className="ui-box ui-group">
      <div className="ui-title-row">
        <strong style={{ fontSize: 13, color: short.length ? 'var(--danger)' : underSafety.length || tooLate.length ? 'var(--warning)' : undefined }}>
          {short.length === 0
            ? needs.orders === 1 ? t('{orders} open work order: all {lines} materials covered', { orders: needs.orders, lines: needs.lines.length }) : t('{orders} open work orders: all {lines} materials covered', { orders: needs.orders, lines: needs.lines.length })
            : `${needs.orders === 1 ? t('{orders} open work order', { orders: needs.orders }) : t('{orders} open work orders', { orders: needs.orders })}: ${short.length === 1 ? t('{count} material short', { count: short.length }) : t('{count} materials short', { count: short.length })}`}
          {underSafety.length > 0 && ` · ${t('{underSafety} left under safety stock', { underSafety: underSafety.length })}`}
          {tooLate.length > 0 && ` · ${t(tooLate.length === 1 ? '{count} short before its order arrives' : '{count} short before their orders arrive', { count: tooLate.length })}`}
        </strong>
        {needs.lines.length > 0 && (
          <button type="button" data-act="tiny" onClick={download}>
            {t('Download CSV')}
          </button>
        )}
      </div>
      {needs.problems.length > 0 && (
        <p role="note" className="ui-warning ui-feedback ui-under">
          {t('Not counted: {problems}', { problems: needs.problems.join('; ') })}
        </p>
      )}
      {(planned.drafts.length > 0 || planned.skipped.length > 0 || buy.length > 0) && (
        <div className="ui-wrap-row ui-caption ui-mt1">
          {planned.drafts.length > 0 && (
            <button type="button" data-act="tiny" disabled={drafting} onClick={() => void draftAll()}>
              {drafting
                ? t('Drafting...')
                : planned.drafts.length === 1 ? t('Draft {count} work order for short sub-assemblies', { count: planned.drafts.length }) : t('Draft {count} work orders for short sub-assemblies', { count: planned.drafts.length })}
            </button>
          )}
          {planned.skipped.length > 0 && <span className="inspector-hint">{t('Not drafted: {problems}', { problems: planned.skipped.join('; ') })}</span>}
          {buy.length > 0 && (
            <button type="button" data-act="tiny" disabled={drafts.busy} onClick={draftPurchaseOrder}>
              {buy.length === 1 ? t('Draft a purchase order for {count} short material', { count: buy.length }) : t('Draft a purchase order for {count} short materials', { count: buy.length })}
            </button>
          )}
        </div>
      )}
      {drafted && (
        <p role={drafted.error ? 'alert' : 'status'} style={{ fontSize: 12, margin: '4px 0 0', color: drafted.error ? 'var(--danger)' : 'var(--success)' }}>
          {drafted.text}{' '}
          {!drafted.error && <Link to={`/projects/${encodeURIComponent(projectId)}/runs?view=work-orders`}>{t('Open Work Orders')}</Link>}
        </p>
      )}
      {bought && (
        <p role={bought.error ? 'alert' : 'status'} style={{ fontSize: 12, margin: '4px 0 0', color: bought.error ? 'var(--danger)' : 'var(--success)' }}>
          {bought.text}{' '}
          {!bought.error && <Link to={`/projects/${encodeURIComponent(projectId)}/inventory?tab=purchasing`}>{t('Open Purchasing')}</Link>}
        </p>
      )}
      <details open={short.length > 0 || underSafety.length > 0 || tooLate.length > 0} className="ui-mt1">
        <summary className="ui-caption">
          {short.length > 0 || underSafety.length > 0 || tooLate.length > 0 ? t('Materials') : t('Show all materials')}
        </summary>
        <table aria-label={t('Material needs of open work orders')} data-width="full" data-size="caption" data-gap="above">
          <thead>
            <tr className="ui-row">
              <th className="ui-cell--snug">{t('Material')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Needed')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Usable')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Being made')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text">{t('Short')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text" title={t('Usable, being made and on order, less what the open orders need')}>{t('Left after')}</th>
              <th className="ui-cell--snug ui-right ui-nowrap-text" title={t('Ordered from suppliers and not received yet')}>{t('On order')}</th>
              <th className="ui-cell--snug">{t('For')}</th>
              <th className="ui-cell--snug" title={t('When the open orders, in planned start order, first need more than there is by then')}>{t('Runs short')}</th>
            </tr>
          </thead>
          <tbody>
            {needs.lines.map((line) => (
              <tr key={line.itemId} className="ui-row">
                <td className="ui-cell--snug">
                  {line.itemCode} · {line.itemName}
                  {line.madeHere && (
                    // A sub-assembly: what stock and open orders leave short is made from its own BOM (docs/domain/multi-level-bom.md).
                    <span className="ui-block ui-tiny-dim">
                      {t('made here · own BOM')}
                      {line.shortage > 0 && (
                        <>
                          {' · '}
                          <Link aria-label={t('Make {quantity}: {itemCode} with a work order', { itemCode: line.itemCode ?? '', quantity: formatQty(line.shortage) })}
                            to={`/projects/${encodeURIComponent(projectId)}/runs?view=work-orders&make=${encodeURIComponent(line.itemId)}&quantity=${line.shortage}`}>
                            {t('Make {quantity}', { quantity: formatQty(line.shortage) })}
                          </Link>
                        </>
                      )}
                    </span>
                  )}
                  {(() => {
                    // A shortage of an item that takes no new stock cannot be ordered away (docs/domain/item-status.md).
                    const item = itemById.get(line.itemId)
                    return item && !isActiveItem(item) ? (
                      <span className="ui-block ui-tiny ui-warning">{nameOf('itemStatus', item.itemStatus)}{t(': not reordered')}</span>
                    ) : null
                  })()}
                </td>
                <td className="ui-cell--snug ui-right ui-nowrap-text">
                  {formatQty(line.required)} {line.unit ?? ''}
                </td>
                <td className="ui-cell--snug ui-right ui-nowrap-text">{formatQty(line.usable)}</td>
                <td className="ui-cell--snug ui-right ui-nowrap-text">{line.plannedSupply ? formatQty(line.plannedSupply) : '-'}</td>
                <td className="ui-cell--snug ui-right ui-nowrap-text" style={{ color: line.shortage ? 'var(--danger)' : undefined, fontWeight: line.shortage ? 600 : 400 }}>
                  {line.shortage ? formatQty(line.shortage) : '-'}
                  {line.shortage > 0 && itemById.get(line.itemId)?.purchaseUnit && (
                    <div className="inspector-hint ui-figure-note">
                      {packsFor(line.shortage, itemById.get(line.itemId)?.purchaseUnitQty)} {itemById.get(line.itemId)?.purchaseUnit}
                    </div>
                  )}
                </td>
                {(() => {
                  // Under the item's safety stock once these orders are made: the reorder list would flag it then.
                  const left = after.get(line.itemId)
                  const safety = itemById.get(line.itemId)?.safetyStockQty
                  return (
                    <td className="ui-cell--snug ui-right ui-nowrap-text" style={{ color: left?.underSafety ? 'var(--warning)' : undefined }}>
                      {formatQty(left?.left ?? 0)}
                      {left?.underSafety ? (
                        <div className="ui-tiny">{t('{quantity} under safety {safety}', { quantity: formatQty(left.underSafety), safety: formatQty(safety ?? 0) })}</div>
                      ) : null}
                    </td>
                  )
                })()}
                <td className="ui-cell--snug ui-right ui-nowrap-text">{line.onOrder ? formatQty(line.onOrder) : '-'}</td>
                <td className="ui-cell--snug ui-dim8">
                  {line.orders.map((order) => needLabel(order, formatQty(order.required))).join(', ')}
                </td>
                {(() => {
                  // Red when short in total; orange when covered in total but short before an order arrives (PO25).
                  const from = runsShort.get(line.itemId)
                  return (
                    <td className="ui-cell--snug" style={{ color: from ? (line.shortage ? 'var(--danger)' : 'var(--warning)') : undefined }}>
                      {from ? (
                        <>
                          {from.date ?? t('no date')} · {from.label}
                          <div className="ui-tiny">{t('{quantity} short', { quantity: formatQty(from.short) })}</div>
                        </>
                      ) : '-'}
                    </td>
                  )
                })()}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}
