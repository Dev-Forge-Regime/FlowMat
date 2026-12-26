import { describe, expect, it } from 'vitest'
import type { OpportunityStageTotals } from '../../../entities/crm/api/useCrm'
import { dealLinesPayload, openDeals, overdue, parseProbability, suggestWon } from './crmModel'

const total = (stage: OpportunityStageTotals['stage'], count: number, amount: number, weighted: number, unjudged: number) =>
  ({ stage, count, amount, weighted, unjudged })

describe('crmModel', () => {
  it('adds up the stages of the deals still open', () => {
    expect(openDeals([total('lead', 2, 1000, 300, 1), total('qualified', 0, 0, 0, 0), total('proposal', 1, 500, 250, 0),
      total('won', 9, 9000, 9000, 0), total('lost', 4, 400, 0, 4)])).toEqual({ count: 3, amount: 1500, weighted: 550, unjudged: 1 })
    expect(openDeals([])).toEqual({ count: 0, amount: 0, weighted: 0, unjudged: 0 })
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

  it('reads the lines and probability as typed (ADR-060 decision 8)', () => {
    expect(dealLinesPayload([{ itemId: 'a', quantity: '1,000.5', unitPrice: '0' }, { itemId: '', quantity: '', unitPrice: '' }]))
      .toEqual({ lines: [{ itemId: 'a', quantity: 1000.5, unitPrice: 0 }], error: null })
    expect(dealLinesPayload([{ itemId: 'a', quantity: '0', unitPrice: '1' }]).lines).toBeNull()
    expect(dealLinesPayload([{ itemId: 'a', quantity: '1.23456', unitPrice: '1' }]).lines).toBeNull()
    expect(parseProbability('')).toBeNull()
    expect(parseProbability('40%')).toBe(40)
    expect(parseProbability('101')).toBeUndefined()
  })
})
