import type { ActivityKind, OpportunityDto, OpportunityLineInput, OpportunityStage } from '../../../entities/crm/api/useCrm'
import { t } from '../../../shared/i18n/t'

export const STAGES: OpportunityStage[] = ['lead', 'qualified', 'proposal', 'won', 'lost']
export const KINDS: ActivityKind[] = ['call', 'meeting', 'email', 'visit', 'note']

export function stageText(stage: OpportunityStage): string {
  switch (stage) {
    case 'lead': return t('Lead')
    case 'qualified': return t('Qualified')
    case 'proposal': return t('Proposal')
    case 'won': return t('Won')
    default: return t('Lost')
  }
}

export function kindText(kind: ActivityKind): string {
  switch (kind) {
    case 'call': return t('Call')
    case 'meeting': return t('Meeting')
    case 'email': return t('E-mail')
    case 'visit': return t('Visit')
    default: return t('Note')
  }
}

/** The pipeline: each stage with its opportunities, the expected amounts added up and the weighted ones (amount × probability). */
export function pipeline(opportunities: OpportunityDto[]): { stage: OpportunityStage; items: OpportunityDto[]; amount: number; weighted: number }[] {
  return STAGES.map((stage) => {
    const items = opportunities.filter((one) => one.stage === stage)
    return { stage, items, amount: items.reduce((sum, one) => sum + (one.expectedAmount ?? 0), 0),
      weighted: items.reduce((sum, one) => sum + (one.weightedAmount ?? 0), 0) }
  })
}

/** The forecast (ADR-060 decision 8): the weighted amounts of the deals still open, and how many of them have no probability yet. */
export function forecast(opportunities: Pick<OpportunityDto, 'stage' | 'weightedAmount'>[]): { amount: number; unjudged: number } {
  const open = opportunities.filter((one) => one.stage !== 'won' && one.stage !== 'lost')
  return { amount: open.reduce((sum, one) => sum + (one.weightedAmount ?? 0), 0),
    unjudged: open.filter((one) => one.weightedAmount == null).length }
}

/** A deal's line as typed; numbers stay text so a half-typed value is kept. */
export interface DealLineForm {
  itemId: string
  quantity: string
  unitPrice: string
}

export const EMPTY_DEAL_LINE: DealLineForm = { itemId: '', quantity: '', unitPrice: '' }

export function dealLineForms(opportunity: Pick<OpportunityDto, 'lines'>): DealLineForm[] {
  return opportunity.lines.map((line) => ({ itemId: line.itemId, quantity: String(line.quantity), unitPrice: String(line.unitPrice) }))
}

const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/

/**
 * The lines to send, leaving out rows with nothing chosen and nothing typed; an error when a row is half filled or a number is not
 * more than 0 (a price may be 0), to four decimals and ten whole digits like a quote line.
 */
export function dealLinesPayload(lines: DealLineForm[]): { lines: OpportunityLineInput[] | null; error: string | null } {
  const sent: OpportunityLineInput[] = []
  for (const [at, line] of lines.entries()) {
    const quantity = line.quantity.replace(/[,\s]/g, '')
    const unitPrice = line.unitPrice.replace(/[,\s]/g, '')
    if (!line.itemId && !quantity && !unitPrice) continue
    if (!line.itemId) return { lines: null, error: t('Line {n}: choose an item.', { n: at + 1 }) }
    if (!DECIMAL.test(quantity) || Number(quantity) <= 0) {
      return { lines: null, error: t('Line {n}: the quantity is more than 0, with at most four decimals.', { n: at + 1 }) }
    }
    if (!DECIMAL.test(unitPrice)) return { lines: null, error: t('Line {n}: the unit price is 0 or more, with at most four decimals.', { n: at + 1 }) }
    sent.push({ itemId: line.itemId, quantity: Number(quantity), unitPrice: Number(unitPrice) })
  }
  return { lines: sent, error: null }
}

/** A whole percent from 0 to 100, or null when left empty; undefined when it is not one. */
export function parseProbability(typed: string): number | null | undefined {
  const text = typed.replace(/[%\s]/g, '')
  if (!text) return null
  if (!/^\d{1,3}$/.test(text) || Number(text) > 100) return undefined
  return Number(text)
}

/** The lines a quote written from a deal starts with (ADR-060 decision 8), in the sales form's shape. */
export function quoteLinesFrom(opportunity: Pick<OpportunityDto, 'lines'>): { itemId: string; quantity: string; unitPrice: string; note: string }[] {
  return opportunity.lines.map((line) => ({ itemId: line.itemId, quantity: String(line.quantity), unitPrice: String(line.unitPrice), note: '' }))
}

/** A follow-up's date is past when it is before today (yyyy-mm-dd compare). */
export function overdue(nextStepOn: string | null, today: string): boolean {
  return Boolean(nextStepOn && nextStepOn < today)
}

/** Whether an opportunity whose quote was confirmed (and maybe closed since, ADR-067) is still open, so closing it as won is suggested. */
export function suggestWon(opportunity: Pick<OpportunityDto, 'stage' | 'orderStatus'>): boolean {
  return (opportunity.orderStatus === 'confirmed' || opportunity.orderStatus === 'closed') && opportunity.stage !== 'won' && opportunity.stage !== 'lost'
}
