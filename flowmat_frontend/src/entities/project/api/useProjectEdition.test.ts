import { describe, expect, it } from 'vitest'
import { EDITION_PRESETS, editionAllows } from './useProjectEdition'

describe('editionAllows', () => {
  it('keeps a module the edition leaves out, and shows everything while the edition is unknown', () => {
    expect(editionAllows(EDITION_PRESETS.erp, 'flow')).toBe(false)
    expect(editionAllows(EDITION_PRESETS.erp, 'erp')).toBe(true)
    expect(editionAllows(EDITION_PRESETS.mes, 'erp')).toBe(false)
    expect(editionAllows(undefined, 'mes')).toBe(true)
    expect(editionAllows(EDITION_PRESETS.erp, undefined)).toBe(true)
  })
})
