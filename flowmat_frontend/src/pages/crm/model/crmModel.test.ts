import { describe, expect, it } from 'vitest'
import type { OpportunityDto } from '../../../entities/crm/api/useCrm'
import { dealLinesPayload, forecast, overdue, parseProbability, pipeline, suggestWon } from './crmModel'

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

  it('adds up the forecast of open deals and reads the lines and probability as typed (ADR-060 decision 8)', () => {
    expect(forecast([{ stage: 'lead', weightedAmount: 1000 }, { stage: 'proposal', weightedAmount: null },
      { stage: 'won', weightedAmount: 5000 }])).toEqual({ amount: 1000, unjudged: 1 })
    expect(dealLinesPayload([{ itemId: 'a', quantity: '1,000.5', unitPrice: '0' }, { itemId: '', quantity: '', unitPrice: '' }]))
      .toEqual({ lines: [{ itemId: 'a', quantity: 1000.5, unitPrice: 0 }], error: null })
    expect(dealLinesPayload([{ itemId: 'a', quantity: '0', unitPrice: '1' }]).lines).toBeNull()
    expect(dealLinesPayload([{ itemId: 'a', quantity: '1.23456', unitPrice: '1' }]).lines).toBeNull()
    expect(parseProbability('')).toBeNull()
    expect(parseProbability('40%')).toBe(40)
    expect(parseProbability('101')).toBeUndefined()
  })
})
