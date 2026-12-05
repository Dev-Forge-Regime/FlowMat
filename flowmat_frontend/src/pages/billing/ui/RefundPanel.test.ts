import { describe, expect, it } from 'vitest'
import { typedRefund } from './RefundPanel'

describe('typedRefund (ADR-076)', () => {
  it('reads whole won up to what is left, and empty as all of it', () => {
    expect(typedRefund('1,000', 4000)).toBe(1000)
    expect(typedRefund(' ', 4000)).toBeNull()
    expect(typedRefund('4001', 4000)).toBeUndefined()
    expect(typedRefund('0', 4000)).toBeUndefined()
    expect(typedRefund('1.5', 4000)).toBeUndefined()
  })
})
