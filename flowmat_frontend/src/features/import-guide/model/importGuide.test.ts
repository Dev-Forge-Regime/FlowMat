import { describe, expect, it } from 'vitest'
import { currentImportStep, importGuidePath, importGuideSteps } from './importGuide'

describe('import guide steps', () => {
  it('starts at items in an empty project and ends when all three are there', () => {
    const empty = importGuideSteps({ itemCount: 0, bomStatuses: [], ledgerHasLine: false })
    expect(empty.map((step) => step.done)).toEqual([false, false, false])
    expect(currentImportStep(empty)).toBe('items')
    const all = importGuideSteps({ itemCount: 3, bomStatuses: ['approved'], ledgerHasLine: true })
    expect(currentImportStep(all)).toBeNull()
  })

  it('counts only an approved BOM, not a draft with imported materials', () => {
    const steps = importGuideSteps({ itemCount: 2, bomStatuses: ['draft', 'pending_approval', 'retired'], ledgerHasLine: false })
    expect(steps.find((step) => step.key === 'bom')?.done).toBe(false)
    expect(currentImportStep(steps)).toBe('bom')
  })

  it('leads to the project guide path', () => {
    expect(importGuidePath('prj 1')).toBe('/projects/prj%201/start')
  })
})
