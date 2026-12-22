import { getViewportForBounds } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import { roomAround } from './fitRoom'

describe('roomAround', () => {
  it('gives each side half of the extra room', () => {
    expect(roomAround(0)).toBe('0%')
    expect(roomAround(1)).toBe('25%')
    expect(Number.parseFloat(roomAround(0.15))).toBeCloseTo(6.5217, 3)
  })

  it('fits what it surrounds into a view that much larger', () => {
    // 2000 / 1.15 leaves 130 px on each side, so 1000 is drawn 1740 wide.
    const { x, y, zoom } = getViewportForBounds({ x: 0, y: 0, width: 1000, height: 100 }, 2000, 2000, 0.1, 3, roomAround(0.15))
    expect(zoom).toBeCloseTo(1.74, 5)
    expect(x).toBeCloseTo(130, 5)
    expect(y).toBeCloseTo(913, 5)
  })
})
