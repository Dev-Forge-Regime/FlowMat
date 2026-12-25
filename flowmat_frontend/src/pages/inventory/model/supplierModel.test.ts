import { describe, expect, it } from 'vitest'
import type { SupplierDelivery } from '../../../entities/purchasing/api/usePurchaseOrders'
import type { SupplierDto, SupplierItemDto } from '../../../entities/purchasing/api/useSuppliers'
import {
  EMPTY_SUPPLIER_FORM,
  draftsBySupplier,
  findSupplier,
  leadTimeDate,
  leadTimeText,
  pricesInOrder,
  summaryInOrder,
  supplierChoices,
  supplierCodesFor,
  averageDaysLateText,
  supplierForm,
  supplierPayload,
  supplierProblem,
  usualPriceText,
} from './supplierModel'

const supplier = (overrides: Partial<SupplierDto> = {}): SupplierDto => ({
  supplierId: 's1', projectId: 'p', supplierName: 'Mill Co', contact: 'Kim 010-1234', leadTimeDays: 5, note: null, active: true,
  version: 0, createdBy: 'kim', createdAt: '2041-09-01T09:00:00', updatedBy: null, updatedAt: null, ...overrides,
})
const gone = supplier({ supplierId: 's2', supplierName: 'Gone Co', active: false })

describe('supplierModel', () => {
  it('checks a supplier form before saving', () => {
    expect(supplierPayload(EMPTY_SUPPLIER_FORM).error).toBe('Name the supplier.')
    for (const days of ['-1', '366', '2.5', 'soon']) {
      expect(supplierPayload({ ...EMPTY_SUPPLIER_FORM, supplierName: 'Mill Co', leadTimeDays: days }).error)
        .toBe('Lead time is a whole number of days from 0 to 365.')
    }
    expect(supplierPayload({ supplierName: ' Mill Co ', leadTimeDays: '0', note: ' gate 2 ', active: true }))
      .toEqual({ input: { supplierName: 'Mill Co', leadTimeDays: 0, note: 'gate 2' }, error: null })
    // The partner's contact details are shown, not edited, here.
    expect(supplierForm(supplier({ leadTimeDays: null })))
      .toEqual({ supplierName: 'Mill Co', leadTimeDays: '', note: '', active: true })
  })

  it('offers the active listed suppliers once there is a list, else the ones already used', () => {
    expect(supplierChoices([], ['Old Co'])).toEqual(['Old Co'])
    expect(supplierChoices([supplier(), gone], ['Old Co'])).toEqual(['Mill Co'])
  })

  it('says why an order supplier would be refused', () => {
    const list = [supplier(), gone]
    expect(supplierProblem([], 'Anyone')).toBeNull()
    expect(supplierProblem(list, ' mill co ')).toBeNull()
    expect(findSupplier(list, ' mill co ')?.supplierId).toBe('s1')
    expect(findSupplier(list, ' ')).toBeUndefined()
    expect(supplierProblem(list, 'Anyone ')).toBe('Anyone is not in the supplier list.')
    expect(supplierProblem(list, 'gone co')).toBe('Gone Co is inactive.')
    expect(supplierProblem(list, ' ')).toBeNull()
  })

  it('orders the server sums by name as the language does, after the amounts', () => {
    const named = (supplierName: string, amount: number) => ({ supplierName, ordered: amount, due: amount, lastPrice: amount }) as never
    const rows = [named('Zed', 1), named('가나 상사', 1), named('apple', 5), named('Banana', 1)]
    const names = (list: { supplierName: string }[]) => list.map((one) => one.supplierName)
    const ordered = summaryInOrder({ anyDelivery: true, anySpend: true, delivery: rows, spend: rows, credits: rows,
      pricedItems: [{ itemId: '1', itemCode: 'b' }, { itemId: '2', itemCode: 'A' }] })
    const byName = ['apple', 'Banana', 'Zed', '가나 상사'].sort((left, right) => left.localeCompare(right))
    expect(names(ordered.delivery)).toEqual(byName)
    expect(names(ordered.spend)).toEqual(['apple', ...byName.filter((name) => name !== 'apple')])
    expect(names(ordered.credits)).toEqual(names(ordered.spend))
    expect(ordered.pricedItems.map((one) => one.itemCode)).toEqual(['A', 'b'])
    expect(names(pricesInOrder(rows))).toEqual([...byName.filter((name) => name !== 'apple'), 'apple'])
    expect(supplierChoices([], ['Zed', 'apple'])).toEqual(['apple', 'Zed'])
  })

  it('averages the days late and says what the usual supplier agreed', () => {
    const row = { lateArrivals: 2, daysLate: 4 } as SupplierDelivery
    expect(averageDaysLateText(row)).toBe('2')
    expect(averageDaysLateText({ ...row, lateArrivals: 3 })).toBe('1.3')
    expect(averageDaysLateText({ ...row, lateArrivals: 0, daysLate: 0 })).toBe('—')
    expect(usualPriceText({ supplierName: 'Mill Co', unitPrice: 2.4 })).toBe('Usually from Mill Co at 2.4 agreed.')
    expect(usualPriceText({ supplierName: 'Mill Co', unitPrice: null })).toBe('Usually from Mill Co; no price agreed.')
    expect(usualPriceText(undefined)).toBeNull()
  })

  it('splits draft lines by their items\' usual suppliers', () => {
    const salt = supplier({ supplierId: 's3', supplierName: 'Salt Works', leadTimeDays: null })
    const usual = [{ itemId: 'flour', supplierId: 's1' }, { itemId: 'yeast', supplierId: 's1' }, { itemId: 'salt', supplierId: 's3' },
      { itemId: 'sugar', supplierId: 's2' }] as SupplierItemDto[]
    const line = (itemId: string) => ({ itemId, quantity: 1, expectedDate: null, note: null })
    const plan = draftsBySupplier([line('flour'), line('salt'), line('sugar'), line('yeast'), line('egg')], usual, [supplier(), gone, salt], '2041-09-28')
    expect(plan.groups).toEqual([
      { supplierName: 'Mill Co', expectedDate: '2041-10-03', lines: [line('flour'), line('yeast')] },
      { supplierName: 'Salt Works', expectedDate: null, lines: [line('salt')] },
    ])
    // Sugar's usual supplier is inactive and egg has none.
    expect(plan.rest).toEqual([line('sugar'), line('egg')])
    expect(draftsBySupplier([line('egg')], [], [], '2041-09-28')).toEqual({ groups: [], rest: [line('egg')] })
    // The supplier's own price goes on its lines (PO38).
    const priced = draftsBySupplier([{ ...line('flour'), unitPrice: 1.2 }], [{ itemId: 'flour', supplierId: 's1', unitPrice: 1.25 }] as SupplierItemDto[],
      [supplier()], '2041-09-28')
    expect(priced.groups[0].lines).toEqual([{ ...line('flour'), unitPrice: 1.25 }])
  })

  it('gives the supplier\'s own codes for the items it usually supplies', () => {
    const usual = [{ itemId: 'flour', supplierName: 'Mill Co', supplierItemCode: 'MC-77' }, { itemId: 'salt', supplierName: 'Mill Co', supplierItemCode: null },
      { itemId: 'yeast', supplierName: 'Salt Works', supplierItemCode: 'SW-1' }] as SupplierItemDto[]
    expect(Object.fromEntries(supplierCodesFor(' mill co ', usual))).toEqual({ flour: 'MC-77' })
    expect(supplierCodesFor('Other', usual).size).toBe(0)
  })

  it('puts arrival a lead time after today', () => {
    expect(leadTimeDate('2041-09-28', supplier())).toBe('2041-10-03')
    expect(leadTimeDate('2041-12-30', supplier({ leadTimeDays: 3 }))).toBe('2042-01-02')
    expect(leadTimeDate('2041-09-28', supplier({ leadTimeDays: 0 }))).toBe('2041-09-28')
    expect(leadTimeDate('2041-09-28', supplier({ leadTimeDays: null }))).toBeNull()
    expect(leadTimeDate('2041-09-28', undefined)).toBeNull()
    expect([leadTimeText(5), leadTimeText(1), leadTimeText(0), leadTimeText(null)]).toEqual(['5 days', '1 day', 'same day', ''])
  })
})
