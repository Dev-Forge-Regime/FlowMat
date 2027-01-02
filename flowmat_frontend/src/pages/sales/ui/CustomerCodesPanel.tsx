import { useState } from 'react'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import { useCustomerItemCodeMutations, useCustomerItemCodesQuery, type CustomerItemCodeDto } from '../../../entities/sales/api/useCustomerItemCodes'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { fetchAllCustomerItemCodes } from '../../../entities/sales/api/useValueSheets'
import { ValueSheetPanel } from './ValueSheetPanel'

interface ItemOption {
  itemId: string
  itemCode: string
  itemName: string
}

/**
 * What a customer calls our items (docs/architecture/adr/ADR-119-customer-item-codes.md): one code per item, used to find the item on
 * a quote and printed beside ours. Nothing is asked for until a customer is chosen.
 */
export function CustomerCodesPanel({ projectId, customers, partners, items, itemIds }: {
  projectId: string; customers: PartnerDto[]
  /** Switched-off ones too, whose codes are exported with the rest. */
  partners: PartnerDto[]
  items: ItemOption[]
  /** Every item that is not deleted, switched-off ones too. */
  itemIds: ReadonlySet<string>
}) {
  const [partnerId, setPartnerId] = useState('')
  const codes = useCustomerItemCodesQuery(projectId, partnerId)
  const { create, update, remove } = useCustomerItemCodeMutations(projectId, partnerId)
  const [typed, setTyped] = useState({ itemId: '', code: '', name: '' })
  const [edits, setEdits] = useState<Record<string, { code: string; name: string }>>({})
  const listed = codes.data ?? []
  const mutations = [create, update, remove]
  const busy = mutations.some((one) => one.isPending)
  const failed = mutations.find((one) => one.isError)
  const reset = () => mutations.forEach((one) => one.reset())
  const edited = (one: CustomerItemCodeDto) => edits[one.codeId] ?? { code: one.customerItemCode, name: one.customerItemName ?? '' }

  function save(one: CustomerItemCodeDto) {
    reset()
    const { code, name } = edited(one)
    update.mutate({ codeId: one.codeId, customerItemCode: code.trim(), customerItemName: name.trim() || null, expectedVersion: one.version }, {
      onSuccess: () => setEdits((now) => { const next = { ...now }; delete next[one.codeId]; return next }),
    })
  }

  return <details className="price-list">
    <summary>{t('Customer item codes')}</summary>
    <p className="inspector-hint">{t('What a customer calls your items. Papers written from now on show it beside your code; those already written stay as they are.')}</p>
    <ValueSheetPanel projectId={projectId} sheet="customer-item-codes" title={t('Customer item codes spreadsheet')} onExport={async () => {
      const partnerOf = new Map(partners.map((one) => [one.partnerId, one]))
      // A code of a deleted item cannot be found by it again.
      return (await fetchAllCustomerItemCodes(projectId)).filter((one) => itemIds.has(one.itemId) && partnerOf.has(one.partnerId)).map((one) => ({ ...one,
        partnerCode: partnerOf.get(one.partnerId)?.partnerCode, partnerName: partnerOf.get(one.partnerId)?.partnerName }))
    }} />
    <label>{t('Customer')}<select aria-label={t('Item codes customer')} value={partnerId}
      onChange={(event) => { setPartnerId(event.target.value); setEdits({}); reset() }}>
      <option value="">{t('Choose a customer')}</option>
      {customers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    {partnerId && codes.isError && <p role="alert">{errorMessage(codes.error, t('Could not load the customer item codes.'))}</p>}
    {partnerId && codes.isSuccess && <>
      <div className="ui-scroll-x"><table aria-label={t('Customer item codes')} data-width="full" data-align="left">
        <thead><tr><th>{t('Item')}</th><th>{t("Customer's code")}</th><th>{t("Customer's name for it")}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
        <tbody>
          {listed.length === 0 && <tr><td colSpan={4} className="inspector-hint">{t('No item codes for this customer yet.')}</td></tr>}
          {listed.map((one) => {
            const item = one.itemCode ?? t('Deleted item')
            return <tr key={one.codeId}>
              <td>{item}{one.itemName ? ` · ${one.itemName}` : ''}</td>
              <td><input aria-label={t("Customer's code for {item}", { item })} maxLength={50} data-width="short" value={edited(one).code}
                onChange={(event) => setEdits({ ...edits, [one.codeId]: { ...edited(one), code: event.target.value } })} /></td>
              <td><input aria-label={t("Customer's name for {item}", { item })} maxLength={100} value={edited(one).name}
                onChange={(event) => setEdits({ ...edits, [one.codeId]: { ...edited(one), name: event.target.value } })} /></td>
              <td className="ui-nowrap-text">
                {edits[one.codeId] && <button type="button" disabled={busy || !edited(one).code.trim()} onClick={() => save(one)}>{t('Save')}</button>}
                <button type="button" disabled={busy} aria-label={t("Remove the customer's code for {item}", { item })}
                  onClick={() => { reset(); remove.mutate(one.codeId) }}>{t('Remove')}</button>
              </td>
            </tr>
          })}
        </tbody>
      </table></div>
      <div className="ui-tools ui-tools--end">
        <label>{t('Item')}<select aria-label={t('New code item')} value={typed.itemId} onChange={(event) => setTyped({ ...typed, itemId: event.target.value })}>
          <option value="">{t('Choose an item')}</option>
          {items.filter((item) => !listed.some((one) => one.itemId === item.itemId)).map((item) =>
            <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
        </select></label>
        <label>{t("Customer's code")}<input aria-label={t("New customer's code")} maxLength={50} data-width="short" value={typed.code}
          onChange={(event) => setTyped({ ...typed, code: event.target.value })} /></label>
        <label>{t("Customer's name for it")}<input aria-label={t("New customer's name")} maxLength={100} value={typed.name}
          onChange={(event) => setTyped({ ...typed, name: event.target.value })} /></label>
        <button type="button" disabled={busy || !typed.itemId || !typed.code.trim()} onClick={() => {
          reset()
          create.mutate({ itemId: typed.itemId, customerItemCode: typed.code.trim(), customerItemName: typed.name.trim() || null },
            { onSuccess: () => setTyped({ itemId: '', code: '', name: '' }) })
        }}>{t('Add code')}</button>
      </div>
    </>}
    {failed && <p role="alert">{errorMessage(failed.error)}</p>}
  </details>
}
