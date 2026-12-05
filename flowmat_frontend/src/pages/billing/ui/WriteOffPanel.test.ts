import { describe, expect, it } from 'vitest'
import { typedWriteOff } from './WriteOffPanel'

describe('typedWriteOff (ADR-075)', () => {
  it('reads whole won up to the balance, and empty as the whole balance', () => {
    expect(typedWriteOff('4,000', 10000)).toBe(4000)
    expect(typedWriteOff(' ', 10000)).toBeNull()
    expect(typedWriteOff('10001', 10000)).toBeUndefined()
    expect(typedWriteOff('0', 10000)).toBeUndefined()
    expect(typedWriteOff('12.5', 10000)).toBeUndefined()
  })
})
