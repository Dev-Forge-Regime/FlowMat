import { describe, expect, it } from 'vitest'
import { creditEntry, creditUses, namingTheBox, typedWon } from './purchaseCreditModel'

const line = (lineId: string, leftAmount: number) => ({ lineId, lineNo: 1, orderNumber: 'PO-1', itemCode: 'SALT', itemName: 'Salt',
  supplyAmount: 1000, creditedAmount: 1000 - leftAmount, leftAmount })
const credit = (returnId: string, leftAmount: number) => ({ returnId, purchaseOrderId: 'po', orderNumber: 'PO-1', itemId: null,
  lotNo: null, returnedQuantity: 1, creditNote: null, creditedAt: '2041-09-01T00:00:00Z', creditAmount: leftAmount, usedAmount: 0, leftAmount })

describe('supplier credit note entry', () => {
  it('reads whole won up to what is left', () => {
    expect(typedWon(' 1,000 ', 1000)).toBe(1000)
    expect(typedWon('', 1000)).toBeNull()
    for (const text of ['0', '1001', '1.5', '-1', 'x']) expect(typedWon(text, 1000)).toBeUndefined()
  })

  it('takes the lines with an amount and names the first that cannot give it', () => {
    const rows = [line('a', 600), line('b', 1000)]
    expect(creditEntry(rows, { b: '500' })).toEqual({ lines: [{ invoiceLineId: 'b', supplyAmount: 500 }], invalid: null })
    expect(creditEntry(rows, { a: '601', b: '500' }).invalid?.lineId).toBe('a')
    expect(creditEntry(rows, {}).lines).toEqual([])
  })

  it('uses the chosen credits up to the total', () => {
    const credits = [credit('r1', 700), credit('r2', 700), credit('r3', 700)]
    expect(creditUses(credits, ['r3', 'r1', 'r2'], 1000)).toEqual([{ returnId: 'r1', amount: 700 }, { returnId: 'r2', amount: 300 }])
    expect(creditUses(credits, [], 1000)).toEqual([])
  })
})

describe('the refusal about a different return', () => {
  it('names the box instead of the field', () => {
    expect(namingTheBox('Use it, or send confirmSeparate if it is another.'))
      .toBe('Use it, or tick “The return credit is for a different return” if it is another.')
    expect(namingTheBox('Only 1 is left.')).toBe('Only 1 is left.')
  })
})
