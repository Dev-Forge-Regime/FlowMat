import { useState } from 'react'
import { useSalesPriceTierMutations, useSalesPriceTiersQuery, type SalesPriceTierDto, type SalesPriceTierInput }
  from '../../../entities/sales/api/useSalesPrices'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { typedPrice } from './PriceListPanel'

interface Row {
  minQuantity: string
  validFrom: string
  validTo: string
  unitPrice: string
}

const EMPTY: Row = { minQuantity: '', validFrom: '', validTo: '', unitPrice: '' }

const rowOf = (one: SalesPriceTierDto): Row => ({ minQuantity: String(one.minQuantity), validFrom: one.validFrom,
  validTo: one.validTo ?? '', unitPrice: String(one.unitPrice) })

/** One customer's prices from a quantity on, for a period (docs/architecture/adr/ADR-109-sales-price-tiers.md). */
export function PriceTiers({ projectId, partnerId, items }: {
  projectId: string; partnerId: string; items: { itemId: string; itemCode: string; itemName: string }[]
}) {
  const query = useSalesPriceTiersQuery(projectId, partnerId)
  const { create, update, remove } = useSalesPriceTierMutations(projectId, partnerId)
  const [itemId, setItemId] = useState('')
  const [added, setAdded] = useState<Row>(EMPTY)
  const [edits, setEdits] = useState<Record<string, Row>>({})
  const [error, setError] = useState<string | null>(null)
  const rows = query.data ?? []
  const busy = create.isPending || update.isPending || remove.isPending
  const failed = [create, update, remove].find((one) => one.isError)
  const shown = error ?? (failed ? errorMessage(failed.error) : null)

  /** What to send, or null after saying why not. */
  function input(row: Row, note: string | null): SalesPriceTierInput | null {
    const minQuantity = typedPrice(row.minQuantity)
    const unitPrice = typedPrice(row.unitPrice)
    const why = minQuantity === null ? t('A starting quantity is 0 or more, with at most four decimals.')
      : !row.validFrom ? t('Give the first day.')
      : unitPrice === null ? t('A price is 0 or more, with at most four decimals.') : null
    setError(why)
    create.reset()
    update.reset()
    remove.reset()
    return why ? null
      : { minQuantity: minQuantity!, validFrom: row.validFrom, validTo: row.validTo || null, unitPrice: unitPrice!, note }
  }

  const fields = (row: Row, name: string, change: (next: Row) => void) => <>
    <td><input aria-label={t('Starting quantity of {name}', { name })} inputMode="decimal" data-width="tiny" value={row.minQuantity}
      onChange={(event) => change({ ...row, minQuantity: event.target.value })} /></td>
    <td><input type="date" aria-label={t('First day of {name}', { name })} value={row.validFrom}
      onChange={(event) => change({ ...row, validFrom: event.target.value })} /></td>
    <td><input type="date" aria-label={t('Last day of {name}', { name })} value={row.validTo}
      onChange={(event) => change({ ...row, validTo: event.target.value })} /></td>
    <td><input aria-label={t('Price of {item}', { item: name })} inputMode="decimal" data-width="short" value={row.unitPrice}
      onChange={(event) => change({ ...row, unitPrice: event.target.value })} /></td>
  </>

  if (query.isError) return <p role="alert">{errorMessage(query.error, t('Could not load the prices.'))}</p>
  if (!query.isSuccess) return null
  return <>
    <h2 className="ui-as-h3 ui-flush">{t('Prices by quantity and period')}</h2>
    <p className="inspector-hint">{t('From the quantity on, on order dates in the period; the highest starting quantity wins. Otherwise the price above.')}</p>
    <div className="ui-scroll-x"><table aria-label={t('Prices by quantity and period')} data-width="full" data-align="left">
      <thead><tr><th>{t('Item')}</th><th>{t('From quantity')}</th><th>{t('First day')}</th><th>{t('Last day')}</th>
        <th>{t('Unit price')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={6} className="inspector-hint">{t('No prices by quantity or period yet.')}</td></tr>}
        {rows.map((one) => {
          const name = `${one.itemCode ?? one.itemId} ${formatQty(one.minQuantity)} ${one.validFrom}`
          const row = edits[one.tierId] ?? rowOf(one)
          return <tr key={one.tierId}>
            <td>{one.itemCode ?? one.itemId}{one.itemName ? ` · ${one.itemName}` : ''}</td>
            {fields(row, name, (next) => setEdits({ ...edits, [one.tierId]: next }))}
            <td className="ui-nowrap-text">
              {edits[one.tierId] && <button type="button" disabled={busy} onClick={() => {
                const sent = input(row, one.note)
                if (sent) {
                  update.mutate({ ...sent, tierId: one.tierId, expectedVersion: one.version }, {
                    onSuccess: () => setEdits((now) => { const next = { ...now }; delete next[one.tierId]; return next }),
                  })
                }
              }}>{t('Save')}</button>}
              <button type="button" disabled={busy} aria-label={t('Remove {name}', { name })}
                onClick={() => remove.mutate(one.tierId)}>{t('Remove')}</button>
            </td>
          </tr>
        })}
        <tr>
          <td><select aria-label={t('Item of the new period price')} value={itemId} onChange={(event) => setItemId(event.target.value)}>
            <option value="">{t('Choose an item')}</option>
            {items.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
          </select></td>
          {fields(added, t('the new price'), setAdded)}
          <td><button type="button" disabled={busy || !itemId} onClick={() => {
            const sent = input(added, null)
            if (sent) create.mutate({ ...sent, itemId }, { onSuccess: () => { setItemId(''); setAdded(EMPTY) } })
          }}>{t('Add period price')}</button></td>
        </tr>
      </tbody>
    </table></div>
    {shown && <p role="alert">{shown}</p>}
  </>
}
