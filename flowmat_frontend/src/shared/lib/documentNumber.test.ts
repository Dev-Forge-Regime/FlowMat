import { describe, expect, it } from 'vitest'
import { compareDocumentNumbers } from './documentNumber'

describe('compareDocumentNumbers', () => {
  it('counts the digits at the end as a number', () => {
    expect(['SO-10000', 'SO-9999', 'SO-0002', 'SO-30000', 'SO-0010'].sort(compareDocumentNumbers))
      .toEqual(['SO-0002', 'SO-0010', 'SO-9999', 'SO-10000', 'SO-30000'])
  })

  it('orders another kind by its text', () => {
    expect(['PAY-0001', 'INV-10000', 'INV-9999', ''].sort(compareDocumentNumbers)).toEqual(['', 'INV-9999', 'INV-10000', 'PAY-0001'])
    expect(compareDocumentNumbers('SO-0001', 'SO-0001')).toBe(0)
  })
})
