import { describe, expect, it } from 'vitest'
import type { OpenWorkOrderDto, SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { hasOpenWorkOrders, stillChosen } from './openWorkOrders'

const workOrder = (workOrderId: string, blockedBy: OpenWorkOrderDto['blockedBy'] = null) => ({ workOrderId, blockedBy }) as OpenWorkOrderDto
const order = (...statuses: string[]) => ({ lines: [{}, { workOrders: statuses.map((status) => ({ status })) }] }) as unknown as SalesOrderDto

describe('open work orders of a sales order', () => {
  it('asks only when one is still open', () => {
    expect(hasOpenWorkOrders(order())).toBe(false)
    expect(hasOpenWorkOrders(order('completed', 'cancelled'))).toBe(false)
    expect(hasOpenWorkOrders(order('cancelled', 'in_progress'))).toBe(true)
  })

  it('drops a chosen one that has started or gone since', () => {
    expect(stillChosen([workOrder('a'), workOrder('b', 'started'), workOrder('c')], ['a', 'b', 'gone']).map((one) => one.workOrderId))
      .toEqual(['a'])
  })
})
