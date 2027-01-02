import { describe, expect, it } from 'vitest'
import type { TodayWorkDto, TodayWorkGroupDto } from '../../../entities/billing/api/useTodayWork'
import { groupsToDo, workLink } from './todayWorkModel'

const group = (count: number): TodayWorkGroupDto => ({ count, amount: count * 10, unpricedLines: 0, rows: [] })

describe('todayWorkModel', () => {
  it('leaves out what is done and keeps the order of the day', () => {
    const work: TodayWorkDto = { today: '2041-09-20', payUntil: '2041-09-27', toShip: group(0), toInvoice: group(2), toCollect: group(0),
      toPay: group(1), lateDeliveries: group(3), brokenPromises: 0 }
    expect(groupsToDo(work).map((one) => one.kind)).toEqual(['toInvoice', 'toPay', 'lateDeliveries'])
    expect(groupsToDo(undefined)).toEqual([])
  })

  it('opens each document where it is acted on', () => {
    const row = { id: 'a/1', number: 'SO-0001' }
    expect(workLink('p', 'toShip', row)).toBe('/projects/p/sales?q=SO-0001')
    expect(workLink('p', 'toInvoice', row)).toBe('/projects/p/sales/shipments/a%2F1')
    expect(workLink('p', 'toCollect', row)).toBe('/projects/p/billing?q=SO-0001')
    expect(workLink('p', 'toPay', row)).toBe('/projects/p/billing/payables?q=SO-0001')
    expect(workLink('p', 'lateDeliveries', row)).toBe('/projects/p/inventory?tab=purchasing&order=a%2F1')
  })
})
