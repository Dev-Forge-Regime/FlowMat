import type { AccountCodes, AccountingProfileDto } from '../../../entities/billing/api/useBilling'

export const ACCOUNTS: { field: keyof AccountCodes; label: string }[] = [
  { field: 'receivableAccount', label: '외상매출금' },
  { field: 'revenueAccount', label: '매출' },
  { field: 'outputVatAccount', label: '부가세예수금' },
  { field: 'purchaseAccount', label: '매입' },
  { field: 'inputVatAccount', label: '부가세대급금' },
  { field: 'payableAccount', label: '외상매입금' },
  { field: 'bankAccount', label: '보통예금' },
  { field: 'cashAccount', label: '현금' },
  { field: 'notesReceivableAccount', label: '받을어음' },
  { field: 'notesPayableAccount', label: '지급어음' },
  { field: 'badDebtAccount', label: '대손상각비' },
]

/** What a person typed and the saved codes they typed it over; nothing read since changes either. */
export interface TypedCodes {
  over: AccountingProfileDto
  codes: AccountCodes
}

/** The codes alone, without the project, the version and who saved them. */
export function codesOf(profile: AccountingProfileDto): AccountCodes {
  return Object.fromEntries(ACCOUNTS.map(({ field }) => [field, profile[field]])) as unknown as AccountCodes
}

/** What somebody else saved meanwhile. */
export interface ChangedCode {
  label: string
  from: string
  to: string
}

/**
 * The typed codes over the newest saved ones: a code the person changed stays as typed, every other is the newest. With what
 * changed meanwhile, so that nobody's code is written over unseen.
 */
export function typedOver(typed: TypedCodes, newest: AccountingProfileDto): { typed: TypedCodes; changed: ChangedCode[] } {
  const codes = codesOf(newest)
  for (const { field } of ACCOUNTS) {
    if (typed.codes[field] !== typed.over[field]) codes[field] = typed.codes[field] ?? ''
  }
  return {
    typed: { over: newest, codes },
    changed: ACCOUNTS.filter(({ field }) => newest[field] !== typed.over[field])
      .map(({ field, label }) => ({ label, from: typed.over[field] ?? '', to: newest[field] ?? '' })),
  }
}
