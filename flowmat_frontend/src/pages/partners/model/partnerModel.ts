import type { PartnerDto, PartnerInput, PartnerRole } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'

/** The form as typed; every field is text so a half-typed value stays as it is. */
export interface PartnerForm {
  partnerCode: string
  partnerName: string
  customer: boolean
  supplier: boolean
  businessNumber: string
  representative: string
  contactName: string
  phone: string
  email: string
  address: string
  paymentTermsDays: string
  note: string
  active: boolean
}

export const EMPTY_PARTNER_FORM: PartnerForm = {
  partnerCode: '', partnerName: '', customer: true, supplier: false, businessNumber: '', representative: '', contactName: '',
  phone: '', email: '', address: '', paymentTermsDays: '', note: '', active: true,
}

export function partnerForm(partner: PartnerDto): PartnerForm {
  return {
    partnerCode: partner.partnerCode ?? '',
    partnerName: partner.partnerName,
    customer: partner.customer,
    supplier: partner.supplier,
    businessNumber: partner.businessNumber ?? '',
    representative: partner.representative ?? '',
    contactName: partner.contactName ?? '',
    phone: partner.phone ?? '',
    email: partner.email ?? '',
    address: partner.address ?? '',
    paymentTermsDays: partner.paymentTermsDays == null ? '' : String(partner.paymentTermsDays),
    note: partner.note ?? '',
    active: partner.active,
  }
}

const WEIGHTS = [1, 3, 7, 1, 3, 7, 1, 3, 5]

/** The ten digits of a number typed with or without hyphens and spaces; null when it is not ten digits. */
export function businessNumberDigits(typed: string): string | null {
  const digits = typed.replace(/[\s-]/g, '')
  return /^[0-9]{10}$/.test(digits) ? digits : null
}

/** Whether ten digits end in their check digit, as the server checks it (ADR-051 decision 2). */
export function validBusinessNumber(digits: string): boolean {
  if (!/^[0-9]{10}$/.test(digits)) return false
  const d = [...digits].map(Number)
  const sum = WEIGHTS.reduce((total, weight, i) => total + d[i] * weight, 0) + Math.floor((d[8] * 5) / 10)
  return (10 - (sum % 10)) % 10 === d[9]
}

/** 123-45-67890. */
export function formattedBusinessNumber(digits: string): string {
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`
}

const blank = (text: string) => (text.trim() ? text.trim() : null)

/** What the server is sent, or why not; the server checks the same and more (names and codes that are taken). */
export function partnerPayload(form: PartnerForm): { input: PartnerInput | null; error: string | null } {
  const name = form.partnerName.trim()
  if (!name) return { input: null, error: t('Name the partner.') }
  if (!form.customer && !form.supplier) return { input: null, error: t('A partner is a customer, a supplier or both.') }
  let businessNumber: string | null = null
  if (form.businessNumber.trim()) {
    const digits = businessNumberDigits(form.businessNumber)
    if (!digits) return { input: null, error: t('A business number is ten digits, like 123-45-67890.') }
    if (!validBusinessNumber(digits)) {
      return { input: null, error: t('Business number {number} does not pass its check digit; check it against the registration.',
        { number: formattedBusinessNumber(digits) }) }
    }
    businessNumber = digits
  }
  const email = blank(form.email)
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { input: null, error: t('An e-mail is like name@example.com.') }
  let paymentTermsDays: number | null = null
  if (form.paymentTermsDays.trim()) {
    const days = Number(form.paymentTermsDays)
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      return { input: null, error: t('Payment terms are a whole number of days from 0 to 365.') }
    }
    paymentTermsDays = days
  }
  return {
    error: null,
    input: {
      partnerCode: blank(form.partnerCode),
      partnerName: name,
      customer: form.customer,
      supplier: form.supplier,
      businessNumber,
      representative: blank(form.representative),
      contactName: blank(form.contactName),
      phone: blank(form.phone),
      email,
      address: blank(form.address),
      paymentTermsDays,
      note: blank(form.note),
    },
  }
}

export interface PartnerFilter {
  search: string
  role: PartnerRole | ''
  showInactive: boolean
}

export const EMPTY_PARTNER_FILTER: PartnerFilter = { search: '', role: '', showInactive: false }

/** The partners the filter keeps: by role, switched-off ones only when asked, and a search over names, code and number. */
export function filterPartners(partners: PartnerDto[], filter: PartnerFilter): PartnerDto[] {
  const needle = filter.search.trim().toLowerCase()
  const digits = needle.replace(/[^0-9]/g, '')
  return partners.filter((one) => {
    if (!filter.showInactive && !one.active) return false
    if (filter.role === 'customer' && !one.customer) return false
    if (filter.role === 'supplier' && !one.supplier) return false
    if (!needle) return true
    const texts = [one.partnerName, one.partnerCode, one.contactName, one.representative]
    return texts.some((text) => text?.toLowerCase().includes(needle))
      || (digits.length > 0 && (one.businessNumber ?? '').replace(/-/g, '').includes(digits))
  })
}

/** "Customer", "Supplier" or both, in the current language. */
export function roleText(partner: Pick<PartnerDto, 'customer' | 'supplier'>): string {
  return [partner.customer ? t('Customer') : null, partner.supplier ? t('Supplier') : null].filter(Boolean).join(' · ')
}
