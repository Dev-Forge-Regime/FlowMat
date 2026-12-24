import { dateLocale } from '../../../shared/lib/dateLocale'
import type { RunCostBasis } from '../../../shared/types/api'
import { t } from '../../../shared/i18n/t'

/**
 * Price certainty and price completeness are independent: a historical price may still be unknown. A waste's disposal is
 * priced like an item, so its panel says "disposal costs" where the others say "item prices".
 */
export function costBasisLabel(cost: { costBasis?: RunCostBasis; costBasisAt?: string | null }, prices: 'item' | 'disposal' = 'item'): string {
  const at = cost.costBasisAt ? new Date(cost.costBasisAt).toLocaleString(dateLocale()) : null
  switch (cost.costBasis) {
    case 'CURRENT': return prices === 'disposal' ? t('Current disposal costs.') : t('Current item prices.')
    case 'HISTORICAL': return at ? t('Prices at original finish: {at}.', { at }) : t('Historical price basis unavailable.')
    case 'ESTIMATED': return at
      ? t('Estimated prices at original finish: {at}; some price history is missing.', { at })
      : t('Estimated using current prices: the original finish time is unknown.')
    default: return t('Price basis unavailable.')
  }
}
