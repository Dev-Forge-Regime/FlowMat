import { describe, expect, it } from 'vitest'
import type { SheetResultDto } from '../../../entities/sales/api/useValueSheets'
import { differenceText, EMPTY_RULE, priceRows, ruleInput, ruleText, typedValue } from './priceChangeModel'

const row = (line: number, outcome: 'changed' | 'same' | 'refused', now = '1000', next = '1050') => ({ line, outcome, partnerName: 'A', itemCode: 'B', itemName: 'C',
  changes: outcome === 'changed' ? [{ field: 'unitPrice', now, next }] : [], version: line, message: null })

describe('many prices at once', () => {
  it('sends the new prices and never the percent', () => {
    const look: SheetResultDto = { dryRun: true, added: 0, changed: 3, same: 1, refused: 0, rows: [row(1, 'changed'), row(2, 'same'), row(3, 'changed'), row(4, 'changed')] }
    expect(priceRows(look, ['a', 'b', 'c', 'd'], new Set([3]), { 4: ' 1,111 ' })).toEqual([
      { priceId: 'a', version: 1, now: '1000', unitPrice: '1050' }, { priceId: 'd', version: 4, now: '1000', unitPrice: '1,111' }])
  })

  it('lowers by adding less than nothing, and says the rule', () => {
    const rule = { ...EMPTY_RULE, way: 'lower' as const, value: '1,500', by: 'amount' as const, unit: '10' as const, round: 'up' as const }
    expect(ruleInput(rule)).toEqual({ by: 'amount', value: '-1500', unit: '10', round: 'up' })
    expect(ruleText(rule)).toContain('1,500')
    expect(['5', '3.5', '1,000'].every(typedValue)).toBe(true)
    expect(['', '0', '-5', '5%', '1.23456'].some(typedValue)).toBe(false)
  })

  it('says how far a price goes', () => {
    expect(differenceText('1000', '1050')).toBe('+5%')
    expect(differenceText('1000', '899.9')).toBe('-10%')
    expect(differenceText('0', '5')).toBeNull()
    expect(differenceText('10', 'x')).toBeNull()
  })
})
