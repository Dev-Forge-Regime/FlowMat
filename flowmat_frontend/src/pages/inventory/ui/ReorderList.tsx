import { useState, type FormEvent } from 'react'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useStockAnalysisQuery } from '../../../entities/inventory/api/useStockAnalysis'
import {
  usePlaceSafetyStocksQuery,
  useReorderListQuery,
  useSetPlaceSafetyStockMutation,
} from '../../../entities/inventory/api/useStockAlerts'
import { useStorageLocationsQuery, type StorageLocationDto } from '../../../entities/inventory/api/useStorageLocations'
import { useOpenPurchaseOrdersQuery } from '../../../entities/purchasing/api/usePurchaseOrders'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ItemDto } from '../../../shared/types/api'
import { isActiveItem, pickableItems } from '../model/itemStatusModel'
import { codesWithin } from '../model/locationModel'
import { onOrderByItem, reorderDraftLines } from '../model/purchaseOrderModel'
import { coverLabel } from '../model/stockAnalysisModel'
import {
  orderQuantity,
  orderValue,
  packsFor,
  placeSafetyPayload,
  reorderCsv,
  reorderFileName,
  reorderPlaces,
  reorderTitle,
  suggestedOrder,
  type ReorderRow,
} from '../model/stockAlertModel'
import { useUsualSupplierDrafts } from './useUsualSupplierDrafts'
import { t } from '../../../shared/i18n/t'

/** The use rate the cover and the suggestion are worked out from. */
const USE_DAYS = 30

/**
 * Items whose usable stock over all their records is below their safety stock (docs/domain/stock-alert.md "재주문 목록"),
 * biggest shortfall first; safety stock is set on the item. With a location list it can be one place's list instead
 * (PS4-PS5): the items given a safety stock at that place, against the stock there and in the places inside it. How long
 * the stock lasts and how much to order come from the last 30 days of use (docs/domain/stock-analysis.md), for the place
 * when one is chosen; what the orders cost comes from the items' unit costs. The list downloads as a purchase list. What is
 * on order shows beside it, and the rest can become draft purchase orders, one per usual supplier (docs/domain/purchasing.md
 * PO8-PO9, PO30). Without a
 * location list it is hidden when nothing is short.
 */
export function ReorderList({ projectId }: { projectId: string }) {
  const locations = useStorageLocationsQuery(projectId).data ?? []
  const places = reorderPlaces(locations)
  const [place, setPlace] = useState('')
  const chosen = places.find((one) => one.locationCode === place) ?? null
  const reorderQuery = useReorderListQuery(projectId, chosen?.locationCode ?? null)
  const lines = reorderQuery.data ?? []
  const analysisQuery = useStockAnalysisQuery(projectId, USE_DAYS, lines.length > 0, chosen?.locationCode ?? null)
  const use = new Map((analysisQuery.data?.lines ?? []).map((line) => [line.itemId, line]))
  const items = useItemsQuery(projectId).data ?? []
  const itemById = new Map(items.map((item) => [item.itemId, item]))
  const rows: ReorderRow[] = lines.map((line) => {
    const dailyUse = use.get(line.itemId)?.averageDailyConsumption ?? null
    const item = itemById.get(line.itemId)
    return {
      line, dailyUse, suggested: suggestedOrder(line, dailyUse), unitCost: item?.unitCost ?? null,
      purchaseUnit: item?.purchaseUnit ?? null, purchaseUnitQty: item?.purchaseUnit ? (item.purchaseUnitQty ?? null) : null,
    }
  })
  const values = rows.map((row) => orderValue(orderQuantity(row), row.unitCost))
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const unpriced = values.filter((value) => value === null).length
  // At a place, only what is on order to arrive there or inside it (PO40).
  const onOrder = onOrderByItem(useOpenPurchaseOrdersQuery(projectId).data ?? [], chosen ? codesWithin(locations, chosen.locationId) : null)
  const drafts = useUsualSupplierDrafts(projectId)
  const [drafted, setDrafted] = useState<{ error: boolean; text: string } | null>(null)

  function draft() {
    const draftLines = reorderDraftLines(rows.map((row) => {
      const item = itemById.get(row.line.itemId)
      return { itemId: row.line.itemId, quantity: orderQuantity(row), active: Boolean(item && isActiveItem(item)), unitPrice: row.unitCost }
    }), onOrder)
    if (draftLines.length === 0) {
      setDrafted({ error: true, text: t('What is short is already on order.') })
      return
    }
    void drafts.draft(draftLines, t('From the reorder list'), chosen?.locationCode ?? null).then((result) => {
      if (result) setDrafted(result)
    })
  }

  function download() {
    const url = URL.createObjectURL(new Blob([reorderCsv(rows)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = reorderFileName(chosen?.locationCode ?? null, new Date().toISOString().slice(0, 10))
    link.click()
    URL.revokeObjectURL(url)
  }

  // Without a location list there is nothing to pick, so the list shows only when something is short.
  if (places.length === 0) {
    if (reorderQuery.isError) {
      return <p className="ui-danger ui-caption">{errorMessage(reorderQuery.error, t('Failed to load the reorder list.'))}</p>
    }
    if (lines.length === 0) return null
  }

  return (
    <section aria-label={t('Below safety stock')} className="ui-callout">
      <div className="ui-wrap-row ui-wrap-row--baseline">
        <strong className="ui-small">
          {reorderQuery.isPending ? t('Checking safety stock...') : reorderTitle(lines.length, chosen?.locationCode ?? null)}
        </strong>
        {lines.length > 0 && (
          <span aria-label={t('Suggested orders value')} className="inspector-hint">
            {t('suggested orders ≈ {value}', { value: formatQty(total) })}
            {unpriced > 0 ? ` (${t('{count} without a unit cost', { count: unpriced })})` : ''}
          </span>
        )}
        {places.length > 0 && (
          <label className="ui-caption">
            {t('Reorder at')}{' '}
            <select aria-label={t('Reorder at')} value={chosen?.locationCode ?? ''} onChange={(event) => setPlace(event.target.value)}>
              <option value="">{t('all places (item safety stock)')}</option>
              {places.map((one) => <option key={one.locationId} value={one.locationCode}>{one.path}</option>)}
            </select>
          </label>
        )}
        {lines.length > 0 && (
          <button type="button" data-act="trail" onClick={download}>
            {t('Download CSV')}
          </button>
        )}
        {lines.length > 0 && (
          <button type="button" data-act="tiny" disabled={drafts.busy} onClick={draft}>
            {t('Draft purchase order')}
          </button>
        )}
      </div>
      {drafted && <p role={drafted.error ? 'alert' : 'status'} className="ui-caption ui-tight">{drafted.text}</p>}
      {reorderQuery.isError && (
        <p className="ui-danger ui-caption">{errorMessage(reorderQuery.error, t('Failed to load the reorder list.'))}</p>
      )}
      {lines.length > 0 && (
        <table aria-label={t('Reorder list')} data-width="full" data-size="caption" data-gap="above-snug">
          <thead>
            <tr className="ui-row">
              <th className="ui-cell--snug">{t('Item')}</th>
              <th className="ui-cell--snug ui-right">{t('Usable')}</th>
              <th className="ui-cell--snug ui-right">{t('Safety stock')}</th>
              <th className="ui-cell--snug ui-right">{t('Short')}</th>
              <th className="ui-cell--snug ui-right">{t('Lead time')}</th>
              <th className="ui-cell--snug ui-right" title={t("At the last {USE_DAYS} days' use", { USE_DAYS })}>
                {t('Lasts')}
              </th>
              <th className="ui-cell--snug ui-right" title={t('Shortfall plus what is used during the lead time')}>
                {t('Suggested order')}
              </th>
              <th className="ui-cell--snug ui-right" title={t('Ordered from suppliers and not received yet')}>{t('On order')}</th>
              <th className="ui-cell--snug ui-right" title={t('What is ordered (whole purchase units when the item has one) at the item\'s unit cost')}>
                {t('Order value')}
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const usage = use.get(line.itemId)
              return (
                <tr key={line.itemId} className="ui-row">
                  <td className="ui-cell--snug">
                    {line.itemCode} · {line.itemName}
                  </td>
                  <td className="ui-cell--snug ui-right">
                    {formatQty(line.availableQuantity)} {line.unit ?? ''}
                  </td>
                  <td className="ui-cell--snug ui-right">{formatQty(line.safetyStockQty)}</td>
                  <td className="ui-cell--snug ui-right ui-danger ui-strong">{formatQty(line.shortageQuantity)}</td>
                  <td className="ui-cell--snug ui-right">{line.leadTimeDays != null ? `${line.leadTimeDays} d` : '-'}</td>
                  <td className="ui-cell--snug ui-right" style={{ color: usage?.coverBelowLeadTime ? 'var(--warning)' : undefined }}>
                    {usage ? coverLabel(usage) : '-'}
                  </td>
                  <td className="ui-cell--snug ui-right ui-strong">
                    {formatQty(rows[index].suggested)} {line.unit ?? ''}
                    {rows[index].purchaseUnit && (
                      <div className="inspector-hint ui-figure-note">
                        → {packsFor(rows[index].suggested, rows[index].purchaseUnitQty)} {rows[index].purchaseUnit} ({formatQty(orderQuantity(rows[index]))}{' '}
                        {line.unit ?? ''})
                      </div>
                    )}
                  </td>
                  <td className="ui-cell--snug ui-right">{onOrder.get(line.itemId) ? formatQty(onOrder.get(line.itemId)) : '-'}</td>
                  <td className="ui-cell--snug ui-right">{formatQty(values[index])}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {chosen && <PlaceSafetyStocks key={chosen.locationId} projectId={projectId} place={chosen} items={items} />}
    </section>
  )
}

/** The items a place watches, with their safety stock there (PS1-PS3): set, change or remove one. */
function PlaceSafetyStocks({ projectId, place, items }: { projectId: string; place: StorageLocationDto; items: ItemDto[] }) {
  const listQuery = usePlaceSafetyStocksQuery(projectId)
  const set = useSetPlaceSafetyStockMutation(projectId)
  const [itemId, setItemId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const here = (listQuery.data ?? []).filter((row) => row.locationId === place.locationId)
  const failure = problem ?? (set.isError ? errorMessage(set.error) : listQuery.isError ? errorMessage(listQuery.error) : null)

  function save(event: FormEvent) {
    event.preventDefault()
    const payload = placeSafetyPayload(itemId, quantity)
    setProblem(payload.error)
    if (!payload.input) return
    set.mutate({ locationId: place.locationId, ...payload.input }, {
      onSuccess: () => {
        setItemId('')
        setQuantity('')
      },
    })
  }

  return (
    <div role="group" aria-label={t('Safety stock at {locationCode}', { locationCode: place.locationCode })} className="ui-follow ui-caption">
      <div className="inspector-hint">
        {t('{place} watches only the items given a safety stock here; stock in the places inside it counts.', { place: place.locationCode })}
      </div>
      {here.length > 0 && (
        <ul className="ui-list ui-tight">
          {here.map((row) => (
            <li key={row.placeSafetyStockId}>
              {row.itemCode} · {row.itemName}: {formatQty(row.safetyStockQty)} {row.unit ?? ''}
              <button type="button" data-act="inline" disabled={set.isPending}
                onClick={() => set.mutate({ itemId: row.itemId, locationId: place.locationId, safetyStockQty: null })}>{t('Remove')}</button>
            </li>
          ))}
        </ul>
      )}
      <form aria-label={t('Set safety stock at {locationCode}', { locationCode: place.locationCode })} onSubmit={save}
        className="ui-entry-row ui-mt1">
        <select aria-label={t('Item to watch')} value={itemId} onChange={(event) => setItemId(event.target.value)}>
          <option value="">{t('Item...')}</option>
          {pickableItems(items).map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
        </select>
        <input aria-label={t('Safety stock here')} type="number" min="0" step="any" value={quantity} data-width="short"
          onChange={(event) => setQuantity(event.target.value)} />
        <button type="submit" disabled={set.isPending}>{t('Save')}</button>
      </form>
      {failure && <p role="alert" className="ui-danger ui-under">{failure}</p>}
    </div>
  )
}
