import { describe, expect, it } from 'vitest'
import { keepEdits } from './keepEdits'

const before = { name: 'Mix', quantity: '1', unit: 'kg' }

describe('keepEdits', () => {
  it('takes in what was saved while nothing was changed here', () => {
    expect(keepEdits(before, before, { name: 'Blend', quantity: '2', unit: 'kg' })).toEqual({ name: 'Blend', quantity: '2', unit: 'kg' })
  })

  it('keeps what the user wrote and still takes in the other fields', () => {
    expect(keepEdits(before, { ...before, name: 'Mixing' }, { name: 'Blend', quantity: '2', unit: 'kg' }))
      .toEqual({ name: 'Mixing', quantity: '2', unit: 'kg' })
  })

  it('keeps a field the user emptied', () => {
    expect(keepEdits(before, { ...before, unit: '' }, { ...before, quantity: '3' })).toEqual({ name: 'Mix', quantity: '3', unit: '' })
  })
})
