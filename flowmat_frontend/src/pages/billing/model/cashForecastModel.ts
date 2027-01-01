import type { CashFlowDto, CashForecastDto } from '../../../entities/billing/api/useCashForecast'

export interface CashWeekRow {
  from: string
  to: string
  flow: CashFlowDto
  net: number
  /** What the bank would hold at the end of the week; null until a balance to start from is given. */
  balance: number | null
}

/** In less out; the estimates only when they are wanted. */
export function netOf(flow: CashFlowDto, estimates: boolean): number {
  const invoiced = flow.invoicedIn - flow.invoicedOut
  return estimates ? invoiced + flow.estimatedIn - flow.estimatedOut : invoiced
}

/** A balance as typed, with or without thousands separators; null when it is not whole won. */
export function typedBalance(typed: string): number | null {
  const plain = typed.replace(/[,\s]/g, '')
  return /^-?\d{1,15}$/.test(plain) ? Number(plain) : null
}

/**
 * The weeks with the balance at the end of each. What is past due is not in it: nobody knows the day it will come or go.
 */
export function cashWeeks(forecast: CashForecastDto, opening: number | null, estimates: boolean): CashWeekRow[] {
  let held = opening
  return forecast.weeks.map((week) => {
    const net = netOf(week.flow, estimates)
    held = held === null ? null : held + net
    return { ...week, net, balance: held }
  })
}

/** The first week that ends below zero. */
export function firstShort(rows: CashWeekRow[]): CashWeekRow | undefined {
  return rows.find((row) => row.balance !== null && row.balance < 0)
}
