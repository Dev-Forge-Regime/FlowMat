import { describe, expect, it } from 'vitest'
import type { ProjectedStockDto } from '../../../entities/sales/api/useProjectedStock'
import { askedOf, wholeShipDate } from './shipDateModel'

const line = (itemId: string, quantity: string) => ({ itemId, quantity, unitPrice: '', note: '' })
const found = (earliestShipOn: string | null) => ({ earliestShipOn }) as ProjectedStockDto

describe('askedOf', () => {
  it('sums the lines of an item and leaves out what is not filled in', () => {
    expect(askedOf([line('a', '0.1'), line('b', '2'), line('a', '0.2'), line('', '5'), line('c', ''), line('c', 'x'), line('c', '0')]))
      .toEqual([{ itemId: 'a', quantity: 0.3 }, { itemId: 'b', quantity: 2 }])
  })
})

describe('wholeShipDate', () => {
  it('is the latest day, and unknown when one item has none', () => {
    expect(wholeShipDate([found('2041-03-02'), found('2041-03-09'), found('2041-03-01')])).toBe('2041-03-09')
    expect(wholeShipDate([found('2041-03-02'), found(null)])).toBeNull()
    expect(wholeShipDate([found('2041-03-02'), undefined])).toBeNull()
    expect(wholeShipDate([])).toBeNull()
  })
})
