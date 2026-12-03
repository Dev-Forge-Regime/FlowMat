import { describe, expect, it } from 'vitest'
import type { OpportunityDto } from '../../../entities/crm/api/useCrm'
import { overdue, pipeline, suggestWon } from './crmModel'

const opp = (stage: OpportunityDto['stage'], expectedAmount: number | null) => ({ stage, expectedAmount }) as OpportunityDto

describe('crmModel', () => {
  it('adds up the pipeline by stage', () => {
    const stages = pipeline([opp('lead', 1000), opp('lead', null), opp('proposal', 500)])
    expect(stages.map((one) => [one.stage, one.items.length, one.amount])).toEqual([
      ['lead', 2, 1000], ['qualified', 0, 0], ['proposal', 1, 500], ['won', 0, 0], ['lost', 0, 0]])
  })

  it('marks past follow-ups and suggests closing a confirmed quote as won', () => {
    expect(overdue('2026-11-28', '2026-11-29')).toBe(true)
    expect(overdue('2026-11-29', '2026-11-29')).toBe(false)
    expect(overdue(null, '2026-11-29')).toBe(false)
    expect(suggestWon({ stage: 'proposal', orderStatus: 'confirmed' })).toBe(true)
    expect(suggestWon({ stage: 'won', orderStatus: 'confirmed' })).toBe(false)
    // A closed order (ADR-067) was still ordered.
    expect(suggestWon({ stage: 'proposal', orderStatus: 'closed' })).toBe(true)
    expect(suggestWon({ stage: 'proposal', orderStatus: 'quote' })).toBe(false)
  })
})
