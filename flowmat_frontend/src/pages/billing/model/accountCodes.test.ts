import { describe, expect, it } from 'vitest'
import type { AccountingProfileDto } from '../../../entities/billing/api/useBilling'
import { codesOf, typedOver } from './accountCodes'

const saved: AccountingProfileDto = { projectId: 'p', receivableAccount: '108', revenueAccount: '401', outputVatAccount: '255',
  purchaseAccount: '153', inputVatAccount: '135', payableAccount: '251', bankAccount: '103', cashAccount: '101',
  notesReceivableAccount: '110', notesPayableAccount: '252', badDebtAccount: '835', version: 1 }

describe('typedOver', () => {
  it('keeps what was typed, takes the rest from the newest and says what changed', () => {
    const typed = { over: saved, codes: { ...codesOf(saved), revenueAccount: '4010', cashAccount: '1010' } }
    const newest = { ...saved, revenueAccount: '402', bankAccount: '1030', version: 2 }
    const read = typedOver(typed, newest)
    expect(read.typed.over.version).toBe(2)
    expect(read.typed.codes).toEqual({ ...codesOf(saved), revenueAccount: '4010', cashAccount: '1010', bankAccount: '1030' })
    expect(read.changed).toEqual([{ label: '매출', from: '401', to: '402' }, { label: '보통예금', from: '103', to: '1030' }])
  })

  it('leaves the version and the names of who saved out of the codes', () => {
    expect(codesOf(saved)).not.toHaveProperty('version')
    expect(codesOf(saved)).not.toHaveProperty('projectId')
  })
})
