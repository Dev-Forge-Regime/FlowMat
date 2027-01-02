import { describe, expect, it } from 'vitest'
import type { BillingProfileDto } from '../../../entities/billing/api/useBilling'
import { EMPTY_PROFILE, invoiceTotals, profileForm, profilePayload, profileTypedOver, won } from './billingModel'

describe('billingModel', () => {
  it('works out an invoice in whole won and cuts the tax to the won', () => {
    expect(invoiceTotals([3704, 2500], 'taxable')).toEqual({ supply: 6204, tax: 620, total: 6824 })
    expect(invoiceTotals([2500], 'zero_rated')).toEqual({ supply: 2500, tax: 0, total: 2500 })
    expect(won(6824)).toBe('6,824')
  })

  it('needs a company name and a business number that passes its check digit', () => {
    expect(profilePayload(EMPTY_PROFILE).error).toBe('Name the company.')
    expect(profilePayload({ ...EMPTY_PROFILE, companyName: 'Mill', businessNumber: '220-81-62518' }).error)
      .toBe('Business number 220-81-62518 does not pass its check digit; check it against the registration.')
    expect(profilePayload({ ...EMPTY_PROFILE, companyName: ' Mill ', businessNumber: '220-81-62517' }).input)
      .toEqual({ companyName: 'Mill', businessNumber: '2208162517', representative: null, address: null, businessType: null,
        businessItem: null, email: null })
  })
})

describe('profileTypedOver', () => {
  const saved: BillingProfileDto = { projectId: 'p', companyName: 'Mill', businessNumber: '220-81-62517', representative: 'Kim', address: null,
    businessType: null, businessItem: null, email: null, version: 1, updatedBy: 'a', updatedAt: '2041-03-01T00:00:00Z' }

  it('keeps what was typed, takes the rest from the newest and says what changed', () => {
    const form = { ...profileForm(saved), companyName: 'New Mill' }
    const read = profileTypedOver({ over: saved, form }, { ...saved, companyName: 'Old Mill', address: '1 Mill Road', version: 2 })
    expect(read.typed.over?.version).toBe(2)
    expect(read.typed.form).toEqual({ ...profileForm(saved), companyName: 'New Mill', address: '1 Mill Road' })
    expect(read.changed).toEqual([{ field: 'companyName', from: 'Mill', to: 'Old Mill' }, { field: 'address', from: '', to: '1 Mill Road' }])
  })

  it('works over details nobody had saved yet', () => {
    const read = profileTypedOver({ over: null, form: { ...EMPTY_PROFILE, companyName: 'New Mill' } }, saved)
    expect(read.typed.form).toEqual({ ...profileForm(saved), companyName: 'New Mill' })
  })
})
