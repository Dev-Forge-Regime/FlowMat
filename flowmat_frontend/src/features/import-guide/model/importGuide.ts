import type { BomStatus } from '../../../shared/types/api'

/** The query string the inventory screen reads to offer the way back to the import guide (InventoryRoute). */
export const IMPORT_GUIDE_PARAM = 'guide'
export const IMPORT_GUIDE_VALUE = 'import'

export function importGuidePath(projectId: string) {
  return `/projects/${encodeURIComponent(projectId)}/start`
}

export type ImportGuideStepKey = 'items' | 'bom' | 'stock'

export interface ImportGuideStep {
  key: ImportGuideStepKey
  done: boolean
  /** The inventory tab with the existing import for this step. */
  tab: 'items' | 'boms' | 'stock'
}

/**
 * Items, then an approved BOM, then stock (ROADMAP next-work plan O-2). Each step is done from what the project already
 * has, read with the queries the screens use: an item exists, a BOM is approved, the stock ledger has a line. Nothing here
 * writes; each step only leads to the import that already exists.
 */
export function importGuideSteps(input: {
  itemCount: number
  bomStatuses: BomStatus[]
  ledgerHasLine: boolean
}): ImportGuideStep[] {
  return [
    { key: 'items', done: input.itemCount > 0, tab: 'items' },
    { key: 'bom', done: input.bomStatuses.includes('approved'), tab: 'boms' },
    { key: 'stock', done: input.ledgerHasLine, tab: 'stock' },
  ]
}

/** The first step not done, in order; null when all are. */
export function currentImportStep(steps: ImportGuideStep[]): ImportGuideStepKey | null {
  return steps.find((step) => !step.done)?.key ?? null
}
