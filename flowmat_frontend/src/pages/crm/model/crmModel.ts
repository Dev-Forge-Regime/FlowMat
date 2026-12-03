import type { ActivityKind, OpportunityDto, OpportunityStage } from '../../../entities/crm/api/useCrm'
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

/** The pipeline: each stage with its opportunities and the expected amounts added up. */
export function pipeline(opportunities: OpportunityDto[]): { stage: OpportunityStage; items: OpportunityDto[]; amount: number }[] {
  return STAGES.map((stage) => {
    const items = opportunities.filter((one) => one.stage === stage)
    return { stage, items, amount: items.reduce((sum, one) => sum + (one.expectedAmount ?? 0), 0) }
  })
}

/** A follow-up's date is past when it is before today (yyyy-mm-dd compare). */
export function overdue(nextStepOn: string | null, today: string): boolean {
  return Boolean(nextStepOn && nextStepOn < today)
}

/** Whether an opportunity whose quote was confirmed (and maybe closed since, ADR-067) is still open, so closing it as won is suggested. */
export function suggestWon(opportunity: Pick<OpportunityDto, 'stage' | 'orderStatus'>): boolean {
  return (opportunity.orderStatus === 'confirmed' || opportunity.orderStatus === 'closed') && opportunity.stage !== 'won' && opportunity.stage !== 'lost'
}
