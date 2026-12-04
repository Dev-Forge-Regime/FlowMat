import { describe, expect, it } from 'vitest'
import type { CreditCandidateDto } from '../../../entities/billing/api/useCreditNotes'
import { creditNotePayload, creditTotals } from './creditNoteModel'

const candidate = (returnId: string, supplyAmount: number) => ({ returnId, supplyAmount }) as CreditCandidateDto

describe('creditNoteModel', () => {
  it('adds the chosen returns and takes tax down for a taxable invoice', () => {
    const rows = [candidate('a', 2000), candidate('b', 1005)]
    expect(creditTotals(rows, ['a', 'b'], 'taxable')).toEqual({ supply: 3005, tax: 300, total: 3305 })
    expect(creditTotals(rows, ['b'], 'zero_rated')).toEqual({ supply: 1005, tax: 0, total: 1005 })
  })

  it('refuses no returns, no reason and more than is owed', () => {
    expect(creditNotePayload('inv', [], '2041-09-05', 'x', 0, 100, 'r').error).toBe('Choose the returns to credit.')
    expect(creditNotePayload('inv', ['a'], '2041-09-05', ' ', 2200, 8800, 'r').error).toBe('Say why the invoice is reduced.')
    expect(creditNotePayload('inv', ['a'], '2041-09-05', 'Torn', 2200, 2000, 'r').error)
      .toBe('Only what is still owed can be credited; release a payment from the invoice first.')
    expect(creditNotePayload('inv', ['a'], '2041-09-05', ' Torn ', 2200, 8800, 'r')).toEqual({ error: null,
      input: { invoiceId: 'inv', returnIds: ['a'], issueDate: '2041-09-05', reason: 'Torn', requestId: 'r' } })
  })
})
