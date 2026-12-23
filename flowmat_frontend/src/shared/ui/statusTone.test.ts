import { afterEach, describe, expect, it } from 'vitest'
import { setLanguageForTest } from '../i18n/language'
import { nameOf } from '../i18n/t'
import { statusTone } from './statusTone'

afterEach(() => setLanguageForTest('en'))

describe('statusTone', () => {
  it('tells apart fine, waiting, stopped and out of use', () => {
    expect(['available', 'hold', 'quarantined', 'closed'].map(statusTone)).toEqual(['good', 'warn', 'bad', 'off'])
    expect(statusTone('something new')).toBe('off')
  })

  it('has a Korean word for every status the badge is given', () => {
    setLanguageForTest('ko')
    const codes = {
      itemStatus: ['active', 'inactive', 'discontinued'],
      inventoryStatus: ['available', 'hold', 'quarantined'],
      lotStatus: ['available', 'reserved', 'quarantined', 'inspection pending', 'consumed', 'closed'],
      bomStatus: ['draft', 'pending approval', 'approved', 'retired'],
      equipmentStatus: ['active', 'inactive', 'maintenance'],
      runStatus: ['pending', 'running', 'finished', 'failed'],
      workOrderStatus: ['draft', 'approved', 'in progress', 'completed', 'cancelled'],
      purchaseOrderStatus: ['draft', 'ordered', 'received', 'closed', 'cancelled'],
    }
    for (const [group, names] of Object.entries(codes)) {
      for (const name of names) expect(nameOf(group, name), `${group}:${name}`).not.toBe(name)
    }
  })
})
