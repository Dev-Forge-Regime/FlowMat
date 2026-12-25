import { nameOf, t } from '../../../shared/i18n/t'
import type { LaborCostPerson } from '../../../entities/production/api/useLaborCost'
import type { WorkerLaborRateLineDto } from '../../../entities/workforce/api/useWorkerLaborRates'
import { formatQty } from '../../../shared/lib/formatQty'

interface PremiumAmounts {
  cost: number
  premiumCost?: number | null
  premiumsComplete?: boolean
}

/**
 * " · with pay premiums 162" when the premiums change the amount (docs/architecture/adr/ADR-028-pay-premiums.md decision 12),
 * saying when some days had no attendance and stay at the rate; nothing otherwise.
 */
function premiumText(cost: PremiumAmounts): string {
  if (cost.premiumCost == null || Number(cost.premiumCost) === Number(cost.cost)) return ''
  const amount = t('with pay premiums {amount}', { amount: formatQty(cost.premiumCost) })
  return ` · ${cost.premiumsComplete === false ? t('{amount} (days without attendance at the rate)', { amount }) : amount}`
}

/**
 * "Labor cost: 45", or "Known labor cost: 45 (some worked time has no rate)" (docs/architecture/adr/ADR-025-worker-labor-cost.md),
 * then the amount with the pay premiums when they change it.
 */
export function laborCostText(cost: PremiumAmounts & { costComplete: boolean }): string {
  const values = { cost: formatQty(cost.cost) }
  return (cost.costComplete ? t('Labor cost: {cost}', { ...values })
    : t('Known labor cost: {cost} (some worked time has no rate)', { ...values })) + premiumText(cost)
}

/** "kim: 90 min · 45", "lee: 30 min · no rate", "kim: 120 min · 120 · with pay premiums 132". */
export function laborCostPersonText(person: LaborCostPerson): string {
  const cost = person.costComplete ? formatQty(person.cost)
    : Number(person.cost) > 0 ? t('{cost} known, some without a rate', { cost: formatQty(person.cost) }) : t('no rate')
  return `${person.userId}: ${t('{minutes} min', { minutes: person.workedMinutes })} · ${cost}${premiumText(person)}`
}

/** One saved rate, e.g. "30/h from 2041-09-01 (current) · Base · set by demo-owner". */
export function rateLineText(line: WorkerLaborRateLineDto): string {
  const rate = line.hourlyRate == null ? t('unknown rate') : t('{rate}/h', { rate: formatQty(line.hourlyRate) })
  const from = line.effectiveFrom ? t('from {date}', { date: line.effectiveFrom }) : t('from the start')
  const state = line.state === 'removed' ? t('removed by {who}', { who: line.removedBy ?? t('someone') }) : nameOf('premiumState', line.state)
  return `${rate} ${from} (${state})${line.reason ? ` · ${line.reason}` : ''} · ${t('set by {person}', { person: line.setBy })}`
}
