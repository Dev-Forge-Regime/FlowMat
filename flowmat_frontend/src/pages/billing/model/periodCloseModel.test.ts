import { describe, expect, it } from 'vitest'
import { inClosedMonth, nextMonth } from './periodCloseModel'

describe('closed months (ADR-102)', () => {
  it('holds every date up to the last day of the month closed through', () => {
    expect(inClosedMonth('2041-09', '2041-09-30')).toBe(true)
    expect(inClosedMonth('2041-09', '2040-12-31')).toBe(true)
    expect(inClosedMonth('2041-09', '2041-10-01')).toBe(false)
    expect(inClosedMonth(null, '2041-09-01')).toBe(false)
    // A field not filled in yet says nothing.
    expect(inClosedMonth('2041-09', '')).toBe(false)
  })

  it('counts on into the next year', () => {
    expect(nextMonth('2041-09')).toBe('2041-10')
    expect(nextMonth('2041-12')).toBe('2042-01')
  })
})
