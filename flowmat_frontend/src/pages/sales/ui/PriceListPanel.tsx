import { useState } from 'react'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import { useSalesPriceMutations, useSalesPricesQuery, type SalesPriceDto } from '../../../entities/sales/api/useSalesPrices'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { fetchAllSalesPrices } from '../../../entities/sales/api/useValueSheets'
import { PriceTiers } from './PriceTiers'
import { ValueSheetPanel } from './ValueSheetPanel'

interface ItemOption {
  itemId: string
  itemCode: string
  itemName: string
}

/** 0 or more with at most four decimals, as an order line's price; null when it is not one. */
export function typedPrice(text: string): number | null {
  const trimmed = text.replace(/,/g, '').trim()
  if (!/^\d{1,10}(\.\d{1,4})?$/.test(trimmed)) return null
  return Number(trimmed)
}

/**
 * A customer's own prices (docs/architecture/adr/ADR-072-customer-prices.md): one per item, which a quote line for that customer
 * starts from. Nothing is asked for until a customer is chosen.
 */
export function PriceListPanel({ projectId, customers, partners, items, itemIds }: {
  projectId: string; customers: PartnerDto[]
  /** Switched-off ones too, whose prices are exported with the rest. */
  partners: PartnerDto[]
  items: ItemOption[]
  /** Every item that is not deleted, switched-off ones too. */
  itemIds: ReadonlySet<string>
}) {
  const [partnerId, setPartnerId] = useState('')
  const prices = useSalesPricesQuery(projectId, partnerId)
  const { create, update, remove } = useSalesPriceMutations(projectId, partnerId)
  const [itemId, setItemId] = useState('')
  const [price, setPrice] = useState('')
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const listed = prices.data ?? []
  const busy = create.isPending || update.isPending || remove.isPending
  const failed = [create, update, remove].find((one) => one.isError)
  const shown = error ?? (failed ? errorMessage(failed.error) : null)

  function add() {
    const value = typedPrice(price)
    if (value === null) return setError(t('A price is 0 or more, with at most four decimals.'))
    setError(null)
    create.mutate({ itemId, unitPrice: value, note: null }, { onSuccess: () => { setItemId(''); setPrice('') } })
  }

  function save(one: SalesPriceDto) {
    const value = typedPrice(edits[one.priceId] ?? '')
    if (value === null) return setError(t('A price is 0 or more, with at most four decimals.'))
    setError(null)
    update.mutate({ priceId: one.priceId, unitPrice: value, note: one.note, expectedVersion: one.version }, {
      onSuccess: () => setEdits((current) => { const next = { ...current }; delete next[one.priceId]; return next }),
    })
  }

  return <details className="price-list">
    <summary>{t('Customer prices')}</summary>
    <p className="inspector-hint">{t('A quote line for the customer starts from its price here; quotes keep their own prices.')}</p>
    <ValueSheetPanel projectId={projectId} sheet="sales-prices" title={t('Customer prices spreadsheet')} onExport={async () => {
      const partnerOf = new Map(partners.map((one) => [one.partnerId, one]))
      // A price of a deleted item cannot be found by its code again.
      return (await fetchAllSalesPrices(projectId)).filter((one) => itemIds.has(one.itemId) && partnerOf.has(one.partnerId)).map((one) => ({ ...one,
        partnerCode: partnerOf.get(one.partnerId)?.partnerCode, partnerName: partnerOf.get(one.partnerId)?.partnerName }))
    }} />
    <label>{t('Customer')}<select aria-label={t('Price list customer')} value={partnerId}
      onChange={(event) => { setPartnerId(event.target.value); setEdits({}); setError(null) }}>
      <option value="">{t('Choose a customer')}</option>
      {customers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    {partnerId && prices.isError && <p role="alert">{errorMessage(prices.error, t('Could not load the prices.'))}</p>}
    {partnerId && prices.isSuccess && <>
      <table aria-label={t('Customer prices')} data-width="full" data-align="left">
        <thead><tr><th>{t('Item')}</th><th>{t('Unit price')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
        <tbody>
          {listed.length === 0 && <tr><td colSpan={3} className="inspector-hint">{t('No prices for this customer yet.')}</td></tr>}
          {listed.map((one) => <tr key={one.priceId}>
            <td>{one.itemCode ?? one.itemId}{one.itemName ? ` · ${one.itemName}` : ''}</td>
            <td><input aria-label={t('Price of {item}', { item: one.itemCode ?? one.itemId })} inputMode="decimal" data-width="short"
              value={edits[one.priceId] ?? formatQty(one.unitPrice)}
              onChange={(event) => setEdits({ ...edits, [one.priceId]: event.target.value })} /></td>
            <td className="ui-nowrap-text">
              {edits[one.priceId] !== undefined && <button type="button" disabled={busy} onClick={() => save(one)}>{t('Save')}</button>}
              <button type="button" disabled={busy} onClick={() => remove.mutate(one.priceId)}>{t('Remove')}</button>
            </td>
          </tr>)}
        </tbody>
      </table>
      <div className="ui-tools ui-tools--end">
        <label>{t('Item')}<select aria-label={t('New price item')} value={itemId} onChange={(event) => setItemId(event.target.value)}>
          <option value="">{t('Choose an item')}</option>
          {items.filter((item) => !listed.some((one) => one.itemId === item.itemId)).map((item) =>
            <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
        </select></label>
        <label>{t('Unit price')}<input aria-label={t('New price')} inputMode="decimal" value={price} data-width="short"
          onChange={(event) => setPrice(event.target.value)} /></label>
        <button type="button" disabled={busy || !itemId || !price.trim()} onClick={add}>{t('Add price')}</button>
      </div>
      <PriceTiers key={partnerId} projectId={projectId} partnerId={partnerId} items={items} />
    </>}
    {shown && <p role="alert">{shown}</p>}
  </details>
}
