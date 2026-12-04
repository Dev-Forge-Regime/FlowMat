import { describe, expect, it } from 'vitest'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import {
  EMPTY_PARTNER_FILTER,
  EMPTY_PARTNER_FORM,
  filterPartners,
  partnerPayload,
  validBusinessNumber,
} from './partnerModel'

const partner = (over: Partial<PartnerDto>): PartnerDto => ({
  partnerId: 'p', projectId: 'prj', partnerCode: null, partnerName: 'Mill Co', customer: true, supplier: false,
  businessNumber: null, representative: null, contactName: null, phone: null, email: null, address: null,
  paymentTermsDays: null, creditLimit: null, note: null, active: true, version: 0, createdBy: 'u', createdAt: '2041-01-01T00:00:00Z',
  updatedBy: null, updatedAt: null, ...over,
})

describe('partnerPayload', () => {
  it('sends a business number as its ten digits and blank fields as null', () => {
    const { input, error } = partnerPayload({ ...EMPTY_PARTNER_FORM, partnerName: ' Mill Co ', supplier: true,
      businessNumber: '220-81-62517', paymentTermsDays: '30', email: 'buy@mill.example' })
    expect(error).toBeNull()
    expect(input).toMatchObject({ partnerName: 'Mill Co', customer: true, supplier: true, businessNumber: '2208162517',
      paymentTermsDays: 30, email: 'buy@mill.example', partnerCode: null, phone: null })
  })

  it('refuses a business number whose check digit is wrong, a partner with no role and half a day of terms', () => {
    expect(validBusinessNumber('2208162517')).toBe(true)
    expect(validBusinessNumber('2208162518')).toBe(false)
    expect(partnerPayload({ ...EMPTY_PARTNER_FORM, partnerName: 'A', businessNumber: '220-81-62518' }).error)
      .toBe('Business number 220-81-62518 does not pass its check digit; check it against the registration.')
    expect(partnerPayload({ ...EMPTY_PARTNER_FORM, partnerName: 'A', customer: false }).error)
      .toBe('A partner is a customer, a supplier or both.')
    expect(partnerPayload({ ...EMPTY_PARTNER_FORM, partnerName: 'A', paymentTermsDays: '1.5' }).input).toBeNull()
  })

  it('sends a credit limit as whole won, commas allowed, and empty as no limit (ADR-071)', () => {
    expect(partnerPayload({ ...EMPTY_PARTNER_FORM, partnerName: 'A', creditLimit: '30,000,000' }).input?.creditLimit).toBe(30000000)
    expect(partnerPayload({ ...EMPTY_PARTNER_FORM, partnerName: 'A', creditLimit: ' ' }).input?.creditLimit).toBeNull()
    expect(partnerPayload({ ...EMPTY_PARTNER_FORM, partnerName: 'A', creditLimit: '-1' }).error)
      .toBe('A credit limit is whole won from 0; leave it empty for no limit.')
    expect(partnerPayload({ ...EMPTY_PARTNER_FORM, partnerName: 'A', creditLimit: '10.5' }).input).toBeNull()
  })
})

describe('filterPartners', () => {
  it('keeps a role, hides switched-off partners unless asked and finds a number typed with hyphens', () => {
    const list = [
      partner({ partnerId: 'a', partnerName: 'Mill Co', supplier: true, customer: false, businessNumber: '220-81-62517' }),
      partner({ partnerId: 'b', partnerName: 'Bakery', customer: true }),
      partner({ partnerId: 'c', partnerName: 'Old shop', active: false }),
    ]
    expect(filterPartners(list, { ...EMPTY_PARTNER_FILTER, role: 'customer' }).map((one) => one.partnerId)).toEqual(['b'])
    expect(filterPartners(list, { ...EMPTY_PARTNER_FILTER, showInactive: true }).map((one) => one.partnerId)).toEqual(['a', 'b', 'c'])
    expect(filterPartners(list, { ...EMPTY_PARTNER_FILTER, search: '81-625' }).map((one) => one.partnerId)).toEqual(['a'])
  })
})
