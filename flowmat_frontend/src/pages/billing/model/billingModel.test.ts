import { describe, expect, it } from 'vitest'
import { EMPTY_PROFILE, invoiceTotals, profilePayload, won } from './billingModel'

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
