// Comparing and merging versions of one drawing, for the drawing screen and the workflow canvas.
import type { EditorDocument, EditorElement } from '@dev-forge-regime/flowmat-editor'
import {
  editorDocumentToBackendSaveInput,
  stableJson,
  type ServerEditorDocument,
} from './editorDocumentBackendAdapter'

/** The server's limit on a drawing's block definitions together (ADR-042, "CAD 내용"). */
export const MAX_BLOCK_BYTES = 2 * 1024 * 1024
export const MAX_CARRIED_BYTES = 256 * 1024
export const MAX_DRAWING_BYTES = 16 * 1024 * 1024
/** What an element's fixed fields count for toward the drawing limit. */
export const ELEMENT_BYTES = 200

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

type Keys = Map<string, string>

/** Each element's content as one string, by id. Fields that say the same as their absence are left out. */
function elementKeys(document: EditorDocument): Keys {
  return new Map(editorDocumentToBackendSaveInput(document).elements.map((element) => {
    const { layerId, geometry, ...rest } = element
    const { mirrored, ...placed } = geometry
    return [element.id, stableJson({ ...rest, ...(layerId == null ? null : { layerId }),
      geometry: mirrored === false ? placed : geometry })]
  }))
}

/** Each layer's or block's content as one string, by id, as a save would send it. */
function partKeys(document: EditorDocument, part: 'layers' | 'blocks'): Keys {
  return new Map((editorDocumentToBackendSaveInput(document)[part] ?? []).map((item) => [item.id, stableJson(item)]))
}

/** Whether two documents hold the same drawing (the camera and the editor's counters aside). */
export function sameDrawing(a: EditorDocument, b: EditorDocument): boolean {
  if (settingsChanged(a, b)) return false
  const one = elementKeys(a)
  const other = elementKeys(b)
  return one.size === other.size && [...one].every(([id, key]) => other.get(id) === key)
}

/** The ids both sides gave to different things neither had before: two new things, not one changed twice. */
function clashes(base: Keys, mine: Keys, theirs: Keys): string[] {
  return [...mine].filter(([id, key]) => !base.has(id) && theirs.has(id) && theirs.get(id) !== key).map(([id]) => id)
}

/** How far apart two screens start numbering their new elements. */
const NUMBER_SPREAD = 100_000

/**
 * Where this screen numbers its new elements from. Two people drawing at once would otherwise both make `shape-7`; each
 * starting at a random place keeps their ids apart, so none has to be renamed (which undo cannot follow).
 */
export function ownNumberRange(nextElementSeq: number, random = Math.random()): number {
  return Math.max(1, nextElementSeq) + Math.floor(random * NUMBER_SPREAD)
}

/** A new id for each clashing one: the next number with the same beginning that no side uses. */
function freeIds(clashing: readonly string[], taken: Set<string>, from: number): Map<string, string> {
  const renames = new Map<string, string>()
  for (const id of clashing) {
    const [, stem = id, digits] = /^(.*)-(\d+)$/.exec(id) ?? []
    let number = digits === undefined ? 2 : Math.max(from, Number(digits) + 1)
    while (taken.has(`${stem}-${number}`)) number += 1
    renames.set(id, `${stem}-${number}`)
    taken.add(`${stem}-${number}`)
  }
  return renames
}

/** An element with every id it holds (its own, its group, what a line is bound to, layer and block) renamed. */
function renamed(element: EditorElement, ids: Renames): EditorElement {
  const of = <T extends string>(map: Map<string, string>, id: T) => (map.get(id) ?? id) as T
  const next = { ...element } as unknown as Record<string, unknown> & EditorElement
  if (ids.elements.has(element.id)) next.id = of(ids.elements, element.id)
  if (element.parentId && ids.elements.has(element.parentId)) next.parentId = of(ids.elements, element.parentId)
  if (element.layerId != null && ids.layers.has(element.layerId)) next.layerId = of(ids.layers, element.layerId)
  if (next.type === 'insert' && ids.blocks.has(next.blockId)) next.blockId = of(ids.blocks, next.blockId)
  if (next.type === 'group') next.childIds = next.childIds.map((id) => of(ids.elements, id))
  if (next.type === 'line') {
    for (const end of ['startBinding', 'endBinding'] as const) {
      const binding = next[end]
      if (binding && ids.elements.has(binding.elementId)) {
        next[end] = { ...binding, elementId: of(ids.elements, binding.elementId) }
      }
    }
  }
  // Untouched elements stay the same object, which the editor's undo goes by.
  return Object.keys(next).some((key) => next[key] !== (element as unknown as Record<string, unknown>)[key])
    ? next : element
}

/** Old id to new, for what was given another id. */
export interface Renames {
  elements: Map<string, string>
  layers: Map<string, string>
  blocks: Map<string, string>
}

export function renameDocument(document: EditorDocument, ids: Renames): EditorDocument {
  return {
    ...document,
    elements: document.elements.map((element) => renamed(element, ids)),
    selectedIds: document.selectedIds.map((id) => (ids.elements.get(id) ?? id) as typeof id),
    ...(document.layers ? { layers: ids.layers.size === 0 ? document.layers
      : document.layers.map((layer) => (ids.layers.has(layer.id) ? { ...layer, id: ids.layers.get(layer.id)! } : layer)) }
      : null),
    ...(document.blocks ? { blocks: ids.blocks.size === 0 && ids.layers.size === 0 ? document.blocks
      : document.blocks.map((block) => ({
        ...block,
        id: ids.blocks.get(block.id) ?? block.id,
        // A block's own elements have ids of their own; only the layers and blocks they use are the drawing's.
        elements: block.elements.map((element) => renamed(element, { ...ids, elements: new Map() })),
      })) } : null),
  }
}

/** My document with new things whose ids the other side also used given ids of their own, and which were renamed. */
function withoutClashes(base: EditorDocument, mine: EditorDocument, theirs: EditorDocument):
  { document: EditorDocument; renames: Renames } {
  const ids: Renames = { elements: new Map(), layers: new Map(), blocks: new Map() }
  for (const part of ['layers', 'blocks'] as const) {
    const [was, my, their] = [base, mine, theirs].map((document) => partKeys(document, part))
    ids[part] = freeIds(clashes(was, my, their), new Set([...was.keys(), ...my.keys(), ...their.keys()]), 1)
  }
  let next = renameDocument(mine, ids)
  // Elements are compared with their layers and blocks already renamed.
  const [was, my, their] = [base, next, theirs].map(elementKeys)
  const elements = freeIds(clashes(was, my, their), new Set([...was.keys(), ...my.keys(), ...their.keys()]),
    mine.nextElementSeq)
  if (elements.size > 0) {
    next = renameDocument(next, { elements, layers: new Map(), blocks: new Map() })
    const used = [...elements.values()].map((id) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0))
    next = { ...next, nextElementSeq: Math.max(next.nextElementSeq, ...used.map((number) => number + 1)) }
  }
  return { document: next, renames: { ...ids, elements } }
}

/**
 * One list of things with ids, out of two changes of it. Where only one side changed one, that side's is taken; where
 * both did, mine is kept and its id returned. What says the same on both sides stays my object.
 */
function mergeById<T extends { id: string }>(base: Keys, my: Keys, their: Keys, mine: readonly T[], theirs: readonly T[]) {
  const myItems = new Map(mine.map((item) => [item.id, item]))
  const theirItems = new Map(theirs.map((item) => [item.id, item]))
  const items: T[] = []
  const conflicts: string[] = []
  for (const id of new Set([...their.keys(), ...my.keys()])) {
    const iChanged = my.get(id) !== base.get(id)
    if (iChanged && their.get(id) !== base.get(id) && my.get(id) !== their.get(id)) conflicts.push(id)
    const item = iChanged || my.get(id) === their.get(id) ? myItems.get(id) : theirItems.get(id)
    if (item) items.push(item)
  }
  return { items, conflicts }
}

/** A save that was sent: the server's drawing its changes were worked out against, and the drawing sent. */
export interface SentSave {
  against: EditorDocument
  document: EditorDocument
}

/**
 * `from` with what of mine has reached the server after all: saves whose answer was lost. Only what a save changed from
 * what it was sent against is mine; the rest of it, others' changes merged into it included, is not. Where the server
 * holds such an element, layer, block or setting just as I sent it, what I did to it since counts from there, and where
 * I deleted it and the server has it no more, it is gone from `from` too.
 */
export function withLanded(from: EditorDocument, sent: readonly SentSave[], theirs: ServerEditorDocument): EditorDocument {
  if (sent.length === 0) return from
  const landed = <T extends { id: string }>(keys: (document: EditorDocument) => Keys, items: readonly T[],
    held: readonly T[]) => {
    const server = keys(theirs)
    const byId = new Map(items.map((item) => [item.id, item]))
    const heldById = new Map(held.map((item) => [item.id, item]))
    for (const { against, document } of sent) {
      const before = keys(against)
      const after = keys(document)
      for (const id of new Set([...before.keys(), ...after.keys()])) {
        if (before.get(id) === after.get(id) || after.get(id) !== server.get(id)) continue
        const item = heldById.get(id as T['id'])
        if (item) byId.set(item.id, item)
        else byId.delete(id as T['id'])
      }
    }
    return [...byId.values()]
  }
  const next: EditorDocument = { ...from, elements: landed<EditorElement>(elementKeys, from.elements, theirs.elements) }
  for (const part of ['layers', 'blocks'] as const) {
    const items = landed<{ id: string }>((document) => partKeys(document, part), from[part] ?? [], theirs[part] ?? [])
    if (items.length > 0) Object.assign(next, { [part]: items })
    else if (from[part]?.length) delete next[part]
  }
  for (const setting of ['units', 'drawingScale'] as const) {
    if (sent.some(({ against, document }) => settingKey(against, setting) !== settingKey(document, setting)
      && settingKey(document, setting) === settingKey(theirs, setting))) {
      if (theirs[setting] === undefined) delete next[setting]
      else Object.assign(next, { [setting]: theirs[setting] })
    }
  }
  return next
}

export interface MergedDrawing {
  document: EditorDocument
  /** What both sides changed differently: element ids and setting names. Empty when the merge is safe. */
  conflicts: string[]
  /** What of mine was given another id, for whoever else holds the old one. */
  renames: Renames
}

/**
 * Puts together two changes of the drawing `base`: mine, on screen, and theirs, on the server. New things both gave the
 * same id are both kept, mine under another id.
 */
export function mergeDrawings(base: EditorDocument, mineAsIs: EditorDocument, theirs: ServerEditorDocument): MergedDrawing {
  const { document: mine, renames } = withoutClashes(base, mineAsIs, theirs)
  const elements = mergeById<EditorElement>(elementKeys(base), elementKeys(mine), elementKeys(theirs), mine.elements,
    theirs.elements)
  const conflicts = [...elements.conflicts]
  const document: EditorDocument = {
    ...mine,
    elements: elements.items.sort((a, b) => a.order - b.order),
    // My numbering stays in my own range (`ownNumberRange`); the server keeps the larger of the two.
    nextElementSeq: mine.nextElementSeq,
  }

  for (const part of ['layers', 'blocks'] as const) {
    const merged = mergeById<{ id: string }>(partKeys(base, part), partKeys(mine, part), partKeys(theirs, part),
      mine[part] ?? [], theirs[part] ?? [])
    if (merged.conflicts.length > 0) conflicts.push(part)
    if (merged.items.length > 0) Object.assign(document, { [part]: merged.items })
    else if (mine[part]?.length !== 0) delete document[part]
  }

  for (const setting of ['units', 'drawingScale', 'extra'] as const) {
    const iChanged = settingKey(mine, setting) !== settingKey(base, setting)
    if (iChanged && settingKey(theirs, setting) !== settingKey(base, setting)
      && settingKey(mine, setting) !== settingKey(theirs, setting)) conflicts.push(setting)
    const value = (iChanged ? mine : theirs)[setting]
    if (value === undefined) delete document[setting]
    else Object.assign(document, { [setting]: value })
  }
  return { document, conflicts, renames }
}

export type SaveLimit = 'blocks-too-large' | 'layers-too-large' | 'drawing-too-large'

/**
 * The limit of the server a drawing is over, or null. Blocks count on their own; layers and fields the server does not
 * know count together; and everything counts toward the limit of the drawing (ADR-042).
 */
export function overSaveLimit(document: EditorDocument): SaveLimit | null {
  const saved = editorDocumentToBackendSaveInput(document)
  const size = (value: unknown) => value === undefined ? 0 : new TextEncoder().encode(
    typeof value === 'string' ? value : JSON.stringify(value)).length
  if (size(saved.blocks) > MAX_BLOCK_BYTES) return 'blocks-too-large'
  const elementKnown = new Set(['id', 'type', 'x', 'y', 'width', 'height', 'rotation', 'opacity', 'parentId', 'locked',
    'hidden', 'order', 'geometry', 'style', 'layerId', 'byLayer'])
  const documentExtra = document.extra ? size(document.extra) : 0
  let carried = size(saved.layers) + documentExtra
  let total = carried + size(saved.blocks)
  for (const element of saved.elements) {
    const unknown = Object.entries(element).filter(([key]) => !elementKnown.has(key))
    const extra = unknown.length ? size(Object.fromEntries(unknown)) : 0
    carried += extra
    total += ELEMENT_BYTES + extra + size(element.geometry) + size(element.style)
      + size(element.layerId ?? undefined) + size(element.byLayer)
  }
  if (carried > MAX_CARRIED_BYTES) return 'layers-too-large'
  return total > MAX_DRAWING_BYTES ? 'drawing-too-large' : null
}
