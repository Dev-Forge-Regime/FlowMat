import type { SheetResultDto } from '../../../entities/sales/api/useValueSheets'
import type { SalesPriceDto } from '../../../entities/sales/api/useSalesPrices'
import { t } from '../../../shared/i18n/t'

/** How every chosen price changes (docs/architecture/adr/ADR-128-price-changes.md decision 1). */
export interface RuleForm {
  way: 'raise' | 'lower'
  by: 'percent' | 'amount'
  value: string
  unit: '0.01' | '1' | '10' | '100'
  round: 'nearest' | 'up' | 'down'
}

export const EMPTY_RULE: RuleForm = { way: 'raise', by: 'percent', value: '', unit: '1', round: 'nearest' }

/** More than 0, with at most four decimals; what it is of is the rule's. */
export const typedValue = (value: string) => /^\d{1,10}(,\d{3})*(\.\d{1,4})?$/.test(value.trim()) && Number(value.replace(/,/g, '')) > 0

/** The rule as the server takes it: lowering is adding less than nothing. */
export const ruleInput = (rule: RuleForm) => ({ by: rule.by, value: `${rule.way === 'lower' ? '-' : ''}${rule.value.trim().replace(/,/g, '')}`, unit: rule.unit,
  round: rule.round })

/** The rule in a sentence, so that what is about to happen can be read. */
export function ruleText(rule: RuleForm): string {
  const value = `${rule.value.trim()}${rule.by === 'percent' ? '%' : t(' won')}`
  const change = rule.way === 'raise' ? t('Each price goes up by {value}.', { value }) : t('Each price goes down by {value}.', { value })
  const rounding = rule.round === 'nearest' ? t('The result is rounded to the nearest {unit} won.', { unit: rule.unit })
    : rule.round === 'up' ? t('The result is rounded up to {unit} won, to the higher price.', { unit: rule.unit })
      : t('The result is rounded down to {unit} won, to the lower price.', { unit: rule.unit })
  return `${change} ${rounding}`
}

/** The prices of the customer and the item group chosen; '' is every one. */
export function pricesOf(prices: SalesPriceDto[], partnerId: string, group: string, groupOf: ReadonlyMap<string, string>): SalesPriceDto[] {
  return prices.filter((one) => (!partnerId || one.partnerId === partnerId) && (!group || groupOf.get(one.itemId) === group))
}

/** The price now and the one worked out, of a row that has one. */
export function changeOf(row: SheetResultDto['rows'][number]): { now: string; next: string } | null {
  const found = row.changes.find((one) => one.field === 'unitPrice')
  return found && found.now !== null && found.next !== null ? { now: found.now, next: found.next } : null
}

/** How much higher or lower, such as +5.2%; null from a price of 0. */
export function differenceText(now: string, next: string): string | null {
  const from = Number(now)
  const to = Number(next.replace(/,/g, ''))
  if (!from || !Number.isFinite(to) || !next.trim()) return null
  const percent = Math.round(((to - from) / from) * 1000) / 10
  return `${percent > 0 ? '+' : ''}${percent}%`
}

/** What is saved: the new prices themselves, never the percent, so that sending it again raises nothing twice. */
export function priceRows(look: SheetResultDto, asked: readonly string[], leftOut: ReadonlySet<number>, typed: Readonly<Record<number, string>>) {
  return look.rows.flatMap((row) => {
    const change = changeOf(row)
    return change && row.outcome === 'changed' && !leftOut.has(row.line)
      ? [{ priceId: asked[row.line - 1], version: row.version, now: change.now, unitPrice: (typed[row.line] ?? change.next).trim() }] : []
  })
}
