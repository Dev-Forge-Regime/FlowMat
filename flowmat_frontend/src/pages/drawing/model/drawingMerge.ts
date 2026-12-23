// Comparing and merging versions of one drawing. Elements are compared as the API carries them.
import type { EditorDocument, EditorElement } from '@dev-forge-regime/flowmat-editor'
import {
  editorDocumentToBackendSaveInput,
  stableJson,
  type ServerEditorDocument,
} from '../../../entities/editor-document/model/editorDocumentBackendAdapter'

/** The server's limit on a drawing's block definitions together (ADR-042, "CAD 내용"). */
export const MAX_BLOCK_BYTES = 2 * 1024 * 1024

/** What belongs to the drawing as a whole. A change here needs a full save; element changes leave it alone. */
const SETTINGS = ['units', 'drawingScale', 'layers', 'blocks', 'extra'] as const
type Setting = typeof SETTINGS[number]

function settingKey(document: EditorDocument, setting: Setting): string {
  const value = document[setting]
  return Array.isArray(value) && value.length === 0 ? '' : stableJson(value) ?? ''
}

export function settingsChanged(before: EditorDocument, after: EditorDocument): boolean {
  return SETTINGS.some((setting) => settingKey(before, setting) !== settingKey(after, setting))
}

/** Each element's content as one string, by id. Fields that say the same as their absence are left out. */
function elementKeys(document: EditorDocument): Map<string, string> {
  return new Map(editorDocumentToBackendSaveInput(document).elements.map((element) => {
    const { layerId, geometry, ...rest } = element
    const { mirrored, ...placed } = geometry
    return [element.id, stableJson({ ...rest, ...(layerId == null ? null : { layerId }),
      geometry: mirrored === false ? placed : geometry })]
  }))
}

/** Whether two documents hold the same drawing (the camera and the editor's counters aside). */
export function sameDrawing(a: EditorDocument, b: EditorDocument): boolean {
  if (settingsChanged(a, b)) return false
  const one = elementKeys(a)
  const other = elementKeys(b)
  return one.size === other.size && [...one].every(([id, key]) => other.get(id) === key)
}

export interface MergedDrawing {
  document: EditorDocument
  /** What both sides changed differently: element ids and setting names. Empty when the merge is safe. */
  conflicts: string[]
}

/**
 * Puts together two changes of the drawing `base`: mine, on screen, and theirs, on the server. Where only one side
 * changed an element or a setting, that side's is taken; where both did, mine is kept and named in `conflicts`.
 */
export function mergeDrawings(base: EditorDocument, mine: EditorDocument, theirs: ServerEditorDocument): MergedDrawing {
  const was = elementKeys(base)
  const my = elementKeys(mine)
  const their = elementKeys(theirs)
  const myElements = new Map(mine.elements.map((element) => [String(element.id), element]))
  const theirElements = new Map(theirs.elements.map((element) => [String(element.id), element]))
  const conflicts: string[] = []
  const elements: EditorElement[] = []

  for (const id of new Set([...their.keys(), ...my.keys()])) {
    const iChanged = my.get(id) !== was.get(id)
    if (iChanged && their.get(id) !== was.get(id) && my.get(id) !== their.get(id)) conflicts.push(id)
    const element = iChanged ? myElements.get(id) : theirElements.get(id)
    if (element) elements.push(element)
  }

  const settings: Partial<Record<Setting, unknown>> = {}
  for (const setting of SETTINGS) {
    const iChanged = settingKey(mine, setting) !== settingKey(base, setting)
    if (iChanged && settingKey(theirs, setting) !== settingKey(base, setting)
      && settingKey(mine, setting) !== settingKey(theirs, setting)) conflicts.push(setting)
    settings[setting] = (iChanged ? mine : theirs)[setting]
  }

  const document: EditorDocument = {
    ...mine,
    elements: elements.sort((a, b) => a.order - b.order),
    nextElementSeq: Math.max(mine.nextElementSeq, theirs.nextElementSeq),
  }
  for (const setting of SETTINGS) {
    if (settings[setting] === undefined) delete document[setting]
    else Object.assign(document, { [setting]: settings[setting] })
  }
  return { document, conflicts }
}

export function blocksTooLarge(document: EditorDocument): boolean {
  if (!document.blocks?.length) return false
  const blocks = editorDocumentToBackendSaveInput(document).blocks
  return new TextEncoder().encode(JSON.stringify(blocks)).length > MAX_BLOCK_BYTES
}
