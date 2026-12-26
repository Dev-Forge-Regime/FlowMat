import { describe, expect, it } from 'vitest'
import type { StorageLocationDto } from '../../../entities/inventory/api/useStorageLocations'
import {
  conditionKey,
  conditionText,
  conditionWarning,
  effectiveCondition,
  knownConditions,
  mismatchText,
} from './storageConditionModel'

const place = (locationId: string, parentLocationId: string | null, storageCondition: string | null = null): StorageLocationDto => ({
  locationId, projectId: 'p', parentLocationId, locationCode: locationId.toUpperCase(), locationName: null, locationType: 'bin',
  active: true, note: null, path: locationId.toUpperCase(), depth: 0, stockRecords: 0, itemCount: 0, storageCondition,
})
const cold = place('cold', null, 'Chilled')
const shelf = place('shelf', 'cold')
const freezer = place('freezer', 'cold', ' frozen ')
const dry = place('dry', null)
const all = [cold, shelf, freezer, dry]
const item = (itemId: string, storageCondition: string | null) => ({ itemId, itemCode: itemId.toUpperCase(),
  details: { itemGroup: null, spec: null, barcode: null, sku: null, storageCondition, description: null } })

describe('storage conditions', () => {
  it('compares conditions however they are typed', () => {
    expect(conditionKey('  Chilled   2-8 C ')).toBe('chilled 2-8 c')
    expect(conditionKey('   ')).toBeNull()
    expect(conditionKey(null)).toBeNull()
  })

  it('takes a place\'s own condition, else the nearest outer one', () => {
    expect(effectiveCondition(all, freezer)).toEqual({ condition: 'frozen', from: null })
    expect(effectiveCondition(all, shelf)).toEqual({ condition: 'Chilled', from: cold })
    expect(effectiveCondition(all, dry)).toEqual({ condition: null, from: null })
    expect(conditionText(all, shelf)).toBe('Chilled (from COLD)')
    expect(conditionText(all, cold)).toBe('Chilled')
    expect(conditionText(all, dry)).toBe('—')
  })

  it('points out an item going to a place kept differently', () => {
    expect(conditionWarning(all, 'shelf', 'FISH', 'Frozen')).toBe('FISH is kept "Frozen"; SHELF is "Chilled".')
    expect(conditionWarning(all, 'FREEZER', 'FISH', 'FROZEN')).toBeNull()
    expect(conditionWarning(all, 'dry', 'FISH', 'Frozen')).toBeNull()
    expect(conditionWarning(all, 'nowhere', 'FISH', 'Frozen')).toBeNull()
    expect(conditionWarning(all, 'shelf', 'SALT', null)).toBeNull()
  })

  it('says which items at a place need another condition', () => {
    const fish = { itemId: 'fish', itemCode: 'FISH', storageCondition: 'Frozen' }
    expect(mismatchText({ mismatched: 1, wanting: [fish] })).toBe('1 record needs another condition: FISH (Frozen)')
    expect(mismatchText({ mismatched: 3, wanting: [fish, { itemId: 'ice', itemCode: 'ICE', storageCondition: 'Deep frozen' }] }))
      .toBe('3 records need another condition: FISH (Frozen), ICE (Deep frozen)')
  })

  it('suggests the conditions in use once each', () => {
    expect(knownConditions(all, [item('fish', 'Frozen'), item('salt', null), item('milk', 'chilled')])).toEqual(['Chilled', 'frozen'])
  })
})
