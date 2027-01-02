import { useState } from 'react'
import type { CustomerItemCodeDto } from '../../../entities/sales/api/useCustomerItemCodes'
import { t } from '../../../shared/i18n/t'
import { byCustomerCode } from '../model/customerCodeModel'

/** Adds a line by the customer's own code, as it is on their order (docs/architecture/adr/ADR-119-customer-item-codes.md). */
export function CustomerCodeEntry({ codes, sold, onItem }: {
  codes: CustomerItemCodeDto[]; sold: { itemId: string }[]; onItem: (itemId: string) => void
}) {
  const [typed, setTyped] = useState('')
  const [missing, setMissing] = useState<string | null>(null)
  if (codes.length === 0) return null

  function find() {
    const found = byCustomerCode(codes, typed)
    if (!found || !sold.some((item) => item.itemId === found.itemId)) {
      return setMissing(found ? t('The item of {code} can no longer be sold.', { code: found.customerItemCode })
        : t('This customer has no item code {code}.', { code: typed.trim() }))
    }
    setMissing(null)
    setTyped('')
    onItem(found.itemId)
  }

  return <div className="ui-stack--snug">
    <div className="ui-tools ui-tools--end">
      <label>{t("Add by customer's code")}<input value={typed} maxLength={50} data-width="short" onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          // Enter adds the line; it does not save the quote.
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          if (typed.trim()) find()
        }} /></label>
      <button type="button" disabled={!typed.trim()} onClick={find}>{t('Add line with this code')}</button>
    </div>
    {missing && <p role="alert" className="ui-flush">{missing}</p>}
  </div>
}
