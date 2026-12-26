import { describe, expect, it } from 'vitest'
import type { CreditCandidateDto } from '../../../entities/billing/api/useCreditNotes'
import { allowanceEntry, creditNotePayload, creditTotals, leftToCredit, spreadRate } from './creditNoteModel'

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

describe('one rate off a whole invoice (ADR-104)', () => {
  const lines = (...left: number[]) => left.map((leftSupply, at) => ({ invoiceLineId: `l${at + 1}`, lineNo: at + 1,
    shipmentNumber: 'SH-1', itemCode: 'A', itemName: 'a', unitCode: null, quantity: 1, unitPrice: leftSupply, supplyAmount: leftSupply,
    creditedSupply: 0, leftSupply }))
  const sum = (found: Record<string, string> | null) => Object.values(found ?? {}).reduce((all, one) => all + BigInt(one), 0n)

  it('cuts the total to the won and gives the missing won to the largest lost parts, the earlier line first', () => {
    // 5% of 999 + 999 + 1,010 is 150.4: 150. Each line loses .95, .95 and .50.
    expect(spreadRate(lines(999, 999, 1010), '5')).toEqual({ l1: '50', l2: '50', l3: '50' })
    // 10% of 15 + 25 is 4; both lose a half, so the first line takes the won.
    expect(spreadRate(lines(15, 25), '10')).toEqual({ l1: '2', l2: '2' })
    expect(spreadRate(lines(15, 15), '10')).toEqual({ l1: '2', l2: '1' })
    expect(spreadRate(lines(333), '33.33')).toEqual({ l1: '110' })
  })

  it('takes everything left at 100, leaves out lines with nothing or 0 won, and never passes what a line has', () => {
    expect(spreadRate(lines(8000, 0, 1), '100')).toEqual({ l1: '8000', l3: '1' })
    expect(spreadRate(lines(1, 1, 100), '1')).toEqual({ l3: '1' })
    expect(spreadRate(lines(1, 1, 1), '50')).toEqual({ l1: '1' })
    expect(spreadRate(lines(3), '1')).toEqual({})
    const many = lines(...Array.from({ length: 97 }, (_, at) => at * 13 + 1))
    const found = spreadRate(many, '7.77')!
    expect(sum(found)).toBe((many.reduce((all, one) => all + BigInt(one.leftSupply), 0n) * 777n) / 10000n)
    many.forEach((line) => expect(Number(found[line.invoiceLineId] ?? 0)).toBeLessThanOrEqual(line.leftSupply))
  })

  it('loses nothing on large amounts and takes only a rate', () => {
    expect(sum(spreadRate(lines(900_000_000_000_001, 900_000_000_000_001), '99.99'))).toBe(1_799_820_000_000_001n)
    for (const bad of ['', '0', '100.01', '101', '-5', '5%', '1.234', 'abc']) expect(spreadRate(lines(100), bad)).toBeNull()
    expect(spreadRate(lines(100), '5.')).toEqual({ l1: '5' })
  })
})

describe('the tax left to credit', () => {
  const line = { invoiceLineId: 'l', lineNo: 1, shipmentNumber: 'SH-1', itemCode: 'A', itemName: 'A', unitCode: 'ea', quantity: 10,
    unitPrice: 101, supplyAmount: 1010, creditedSupply: 505, leftSupply: 505 }
  const half = { status: 'issued', supplyAmount: 505, taxAmount: 50 } as never

  it('goes with the last of the supply, so no rounding stays owed', () => {
    const invoice = { supplyAmount: 1010, taxAmount: 101 }
    expect(allowanceEntry([line], { l: '505' }, 'taxable', leftToCredit(invoice, [half])).total).toBe(556)
    expect(allowanceEntry([line], { l: '500' }, 'taxable', leftToCredit(invoice, [half])).total).toBe(550)
    expect(allowanceEntry([line], { l: '505' }, 'taxable', leftToCredit(invoice, [])).total).toBe(555)
  })
})
