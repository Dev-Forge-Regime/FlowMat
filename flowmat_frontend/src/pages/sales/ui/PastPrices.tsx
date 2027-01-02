import type { PastPriceDto } from '../../../entities/sales/api/useSalesPrices'
import { t } from '../../../shared/i18n/t'
import { formatQty } from '../../../shared/lib/formatQty'

/** What this customer paid for the line's item before (docs/architecture/adr/ADR-118-sales-reorder.md), to read or to take. */
export function PastPrices({ line, prices, onUse }: { line: number; prices: PastPriceDto[]; onUse: (unitPrice: number) => void }) {
  if (prices.length === 0) return null
  const [last, ...earlier] = prices
  return <div className="inspector-hint">
    <PastPrice line={line} price={last} text={t('Last sold at {price}', { price: formatQty(last.unitPrice) })} onUse={onUse} />
    {earlier.length > 0 && <details>
      <summary>{t('Earlier prices')}</summary>
      {earlier.map((one, at) => <PastPrice key={at} line={line} price={one} text={formatQty(one.unitPrice)} onUse={onUse} />)}
    </details>}
  </div>
}

function PastPrice({ line, price, text, onUse }: { line: number; price: PastPriceDto; text: string; onUse: (unitPrice: number) => void }) {
  return <div>{text} · {price.orderDate} · {`${formatQty(price.quantity)} ${price.unitCode ?? ''}`.trim()}{' '}
    <button type="button" data-tone="link" aria-label={t('Line {n}: use the price of {number}', { n: line, number: price.orderNumber })}
      onClick={() => onUse(price.unitPrice)}>{t('Use')}</button></div>
}
