import { describe, expect, it } from 'vitest'
import type { ItemDto } from '../../../shared/types/api'
import { EMPTY_ITEM_FILTER, duplicateCodes, filterItems } from './listFilterModel'

const item = (itemCode: string, fields: Partial<ItemDto> = {}) =>
  ({ itemId: itemCode.toLowerCase(), itemCode, itemName: `${itemCode} name`, itemType: 'material', itemStatus: 'active', lotManageYn: 'N', ...fields }) as ItemDto

describe('filterItems', () => {
  const items = [item('FLOUR', { lotManageYn: 'Y' }), item('SALT', { itemStatus: 'inactive' }), item('BREAD', { itemType: 'finished_good' })]

  it('matches code, name or type, ignoring case', () => {
    expect(filterItems(items, EMPTY_ITEM_FILTER)).toHaveLength(3)
    expect(filterItems(items, { ...EMPTY_ITEM_FILTER, text: 'sal' }).map((i) => i.itemCode)).toEqual(['SALT'])
    expect(filterItems(items, { ...EMPTY_ITEM_FILTER, text: 'FINISHED' }).map((i) => i.itemCode)).toEqual(['BREAD'])
  })

  it('matches group, barcode and SKU too', () => {
    const detailed = [
      ...items,
      item('RYE', { details: { itemGroup: 'Flour', spec: null, barcode: '8801234', sku: 'SKU-9', storageCondition: null, description: null } }),
    ]
    expect(filterItems(detailed, { ...EMPTY_ITEM_FILTER, text: 'flour' }).map((i) => i.itemCode)).toEqual(['FLOUR', 'RYE'])
    expect(filterItems(detailed, { ...EMPTY_ITEM_FILTER, text: '880123' }).map((i) => i.itemCode)).toEqual(['RYE'])
    expect(filterItems(detailed, { ...EMPTY_ITEM_FILTER, text: 'sku-9' }).map((i) => i.itemCode)).toEqual(['RYE'])
  })

  it('narrows by status and LOT tracking', () => {
    expect(filterItems(items, { ...EMPTY_ITEM_FILTER, status: 'inactive' }).map((i) => i.itemCode)).toEqual(['SALT'])
    expect(filterItems(items, { ...EMPTY_ITEM_FILTER, lotTrackedOnly: true }).map((i) => i.itemCode)).toEqual(['FLOUR'])
  })
})

describe('duplicateCodes', () => {
  it('lists codes used by more than one item, exactly as written', () => {
    const items = [item('SALT'), item('FLOUR'), { ...item('SALT'), itemId: 'salt-2' }, item('flour'), { ...item('SALT'), itemId: 'salt-3' }]
    expect(duplicateCodes(items)).toEqual([{ code: 'SALT', count: 3 }])
    expect(duplicateCodes([item('A'), item('B')])).toEqual([])
  })
})
