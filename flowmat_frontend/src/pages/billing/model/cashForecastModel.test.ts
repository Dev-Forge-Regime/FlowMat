import { describe, expect, it } from 'vitest'
import type { CashFlowDto, CashForecastDto } from '../../../entities/billing/api/useCashForecast'
import { cashWeeks, firstShort, netOf, typedBalance } from './cashForecastModel'

const flow = (invoicedIn: number, estimatedIn: number, invoicedOut: number, estimatedOut: number): CashFlowDto =>
  ({ invoicedIn, estimatedIn, invoicedOut, estimatedOut })
const forecast: CashForecastDto = { today: '2041-09-20', overdue: flow(900, 0, 0, 0), later: flow(0, 0, 0, 0), undated: flow(0, 0, 0, 0),
  unappliedIn: 0, unappliedOut: 0, unpricedLines: 0, weeks: [
    { from: '2041-09-20', to: '2041-09-26', flow: flow(100, 50, 30, 0) },
    { from: '2041-09-27', to: '2041-10-03', flow: flow(0, 200, 300, 20) },
  ] }

describe('cashForecastModel', () => {
  it('takes estimates only when wanted', () => {
    expect(netOf(forecast.weeks[0].flow, false)).toBe(70)
    expect(netOf(forecast.weeks[0].flow, true)).toBe(120)
  })

  it('carries the balance from week to week, without what is past due', () => {
    expect(cashWeeks(forecast, 100, true).map((row) => row.balance)).toEqual([220, 100])
    const invoicedOnly = cashWeeks(forecast, 100, false)
    expect(invoicedOnly.map((row) => row.balance)).toEqual([170, -130])
    expect(firstShort(invoicedOnly)?.from).toBe('2041-09-27')
  })

  it('shows no balance without one to start from', () => {
    const rows = cashWeeks(forecast, null, true)
    expect(rows.map((row) => row.balance)).toEqual([null, null])
    expect(firstShort(rows)).toBeUndefined()
  })

  it('reads a typed balance', () => {
    expect(typedBalance(' 1,234,000 ')).toBe(1234000)
    expect(typedBalance('-50')).toBe(-50)
    for (const typed of ['', '1.5', 'abc', '-']) expect(typedBalance(typed)).toBeNull()
  })
})

describe('monthly expenses', () => {
  it('go out of the net with or without the estimates, and a server without them counts none', () => {
    const flow = { invoicedIn: 1000, estimatedIn: 500, invoicedOut: 300, estimatedOut: 100, plannedOut: 250 }
    expect(netOf(flow, false)).toBe(450)
    expect(netOf(flow, true)).toBe(850)
    expect(netOf({ ...flow, plannedOut: undefined }, false)).toBe(700)
  })
})
