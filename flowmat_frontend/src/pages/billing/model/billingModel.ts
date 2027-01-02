import type { BillingProfileDto, BillingProfileInput, TaxType } from '../../../entities/billing/api/useBilling'
import { businessNumberDigits, formattedBusinessNumber, validBusinessNumber } from '../../../shared/lib/businessNumber'
import { t } from '../../../shared/i18n/t'

export type ProfileForm = Record<keyof BillingProfileInput, string>

export const EMPTY_PROFILE: ProfileForm = { companyName: '', businessNumber: '', representative: '', address: '', businessType: '',
  businessItem: '', email: '' }

export function profileForm(profile: BillingProfileDto | null | undefined): ProfileForm {
  if (!profile) return EMPTY_PROFILE
  return { companyName: profile.companyName, businessNumber: profile.businessNumber, representative: profile.representative ?? '',
    address: profile.address ?? '', businessType: profile.businessType ?? '', businessItem: profile.businessItem ?? '',
    email: profile.email ?? '' }
}

/** Typed details and the saved ones they were typed over (null before the first save); nothing read since changes either. */
export interface TypedProfile {
  over: BillingProfileDto | null
  form: ProfileForm
}

/**
 * The typed details over the newest saved ones: a field the person changed stays as typed, every other is the newest. With the fields
 * somebody else changed meanwhile, so that nothing is written over unseen.
 */
export function profileTypedOver(typed: TypedProfile, newest: BillingProfileDto | null): {
  typed: TypedProfile
  changed: { field: keyof ProfileForm; from: string; to: string }[]
} {
  const before = profileForm(typed.over)
  const now = profileForm(newest)
  const fields = Object.keys(EMPTY_PROFILE) as (keyof ProfileForm)[]
  const form = { ...now }
  for (const field of fields) if (typed.form[field] !== before[field]) form[field] = typed.form[field]
  return { typed: { over: newest, form },
    changed: fields.filter((field) => now[field] !== before[field]).map((field) => ({ field, from: before[field], to: now[field] })) }
}

/** What the server is sent, or why not: a name and a business number that passes its check digit (ADR-056 decision 2). */
export function profilePayload(form: ProfileForm): { input: BillingProfileInput | null; error: string | null } {
  if (!form.companyName.trim()) return { input: null, error: t('Name the company.') }
  const digits = businessNumberDigits(form.businessNumber)
  if (!digits) return { input: null, error: t('A business number is ten digits, like 123-45-67890.') }
  if (!validBusinessNumber(digits)) {
    return { input: null, error: t('Business number {number} does not pass its check digit; check it against the registration.',
      { number: formattedBusinessNumber(digits) }) }
  }
  const blank = (value: string) => value.trim() || null
  return { error: null, input: { companyName: form.companyName.trim(), businessNumber: digits, representative: blank(form.representative),
    address: blank(form.address), businessType: blank(form.businessType), businessItem: blank(form.businessItem), email: blank(form.email) } }
}

/** The supply amount, tax and total of chosen shipments in whole won, as the server works them out (ADR-056 decision 4). */
export function invoiceTotals(supplies: number[], taxType: TaxType): { supply: number; tax: number; total: number } {
  const supply = supplies.reduce((sum, one) => sum + one, 0)
  const tax = taxType === 'taxable' ? Math.floor(supply / 10) : 0
  return { supply, tax, total: supply + tax }
}

/** Whole won with thousands separators: 6,824. */
export function won(amount: number | null | undefined): string {
  return amount == null ? '—' : Math.round(amount).toLocaleString('en-US')
}

export function taxTypeText(type: TaxType): string {
  return type === 'taxable' ? t('Taxable (10%)') : type === 'zero_rated' ? t('Zero-rated') : t('Exempt')
}
