// Comparing and merging versions of one drawing, for the drawing screen and the workflow canvas.
import {
  renameElementIds,
  updateAnchoredDimensions,
  type EditorDocument,
  type EditorElement,
  type ElementId,
  type Layout,
} from '@dev-forge-regime/flowmat-editor'
import {
  editorDocumentToBackendSaveInput,
  stableJson,
  type BackendEditorElementInput,
  type ServerEditorDocument,
} from './editorDocumentBackendAdapter'

/** The server's limit on a drawing's block definitions together (ADR-042, "CAD 내용"). */
export const MAX_BLOCK_BYTES = 2 * 1024 * 1024
export const MAX_CARRIED_BYTES = 256 * 1024
export const MAX_DRAWING_BYTES = 16 * 1024 * 1024
export const MAX_LAYOUT_BYTES = 2 * 1024 * 1024
/** What an element's fixed fields count for toward the drawing limit. */
export const ELEMENT_BYTES = 200

/** What belongs to the drawing as a whole. A change here needs a full save; element changes leave it alone. */
const SETTINGS = ['units', 'drawingScale', 'layers', 'blocks', 'dimensionStyles', 'layouts', 'extra'] as const
type Setting = typeof SETTINGS[number]

function settingKey(document: EditorDocument, setting: Setting): string {
  const value = document[setting]
  return Array.isArray(value) && value.length === 0 ? '' : stableJson(value) ?? ''
}

export function settingsChanged(before: EditorDocument, after: EditorDocument): boolean {
  return SETTINGS.some((setting) => settingKey(before, setting) !== settingKey(after, setting))
}

/** The settings that are lists of things with ids, merged one by one. */
const PARTS = ['layers', 'blocks', 'dimensionStyles', 'layouts'] as const
type Part = typeof PARTS[number]

type Keys = Map<string, string>

/** An element's content as one string. Fields that say the same as their absence are left out. */
function elementKey({ layerId, geometry, ...rest }: BackendEditorElementInput): string {
  const { mirrored, ...placed } = geometry
  return stableJson({ ...rest, ...(layerId == null ? null : { layerId }), geometry: mirrored === false ? placed : geometry })
}

/** Each element's content, by id. */
function elementKeys(document: EditorDocument): Keys {
  return new Map(editorDocumentToBackendSaveInput(document).elements.map((element) => [element.id, elementKey(element)]))
}

/** One layout as a save would send it. */
function sentLayout(document: EditorDocument, id: string) {
  return (editorDocumentToBackendSaveInput(document).layouts ?? []).find((layout) => layout.id === id)
}

function sheetElementKeys(document: EditorDocument, id: string): Keys {
  return new Map((sentLayout(document, id)?.elements ?? []).map((element) => [element.id, elementKey(element)]))
}

function viewportKeys(document: EditorDocument, id: string): Keys {
  return new Map((sentLayout(document, id)?.viewports ?? []).map((viewport) => [viewport.id, stableJson(viewport)]))
}

/** Each layer's, block's, dimension style's or layout's content as one string, by id, as a save would send it. */
function partKeys(document: EditorDocument, part: Part): Keys {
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

/**
 * An element with every id it holds renamed: its own, its group, what a line is bound to and a dimension follows (the
 * editor's `renameElementIds`), and its layer, block and dimension style.
 */
function renamed(element: EditorElement, ids: Renames): EditorElement {
  const of = <T extends string>(map: Map<string, string>, id: T) => (map.get(id) ?? id) as T
  let next = element
  if (ids.elements.size > 0) {
    const linked = renameElementIds(element, (id) => of<ElementId>(ids.elements, id))
    // Untouched elements stay the same object, which the editor's undo goes by.
    if (stableJson(linked) !== stableJson(element)) next = linked
  }
  if (next.layerId != null && ids.layers.has(next.layerId)) next = { ...next, layerId: of(ids.layers, next.layerId) }
  if (next.type === 'insert' && ids.blocks.has(next.blockId)) next = { ...next, blockId: of(ids.blocks, next.blockId) }
  if ((next.type === 'dimension' || next.type === 'leader') && next.styleId && ids.dimensionStyles.has(next.styleId)) {
    next = { ...next, styleId: of(ids.dimensionStyles, next.styleId) }
  }
  return next
}

/** Old id to new, for what was given another id. */
export interface Renames {
  elements: Map<string, string>
  layers: Map<string, string>
  blocks: Map<string, string>
  dimensionStyles: Map<string, string>
  layouts: Map<string, string>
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
    ...(document.dimensionStyles ? { dimensionStyles: ids.dimensionStyles.size === 0 ? document.dimensionStyles
      : document.dimensionStyles.map((style) => (ids.dimensionStyles.has(style.id)
        ? { ...style, id: ids.dimensionStyles.get(style.id)! } : style)) } : null),
    ...(document.layouts ? { layouts: Object.values(ids).every((map) => map.size === 0) ? document.layouts
      : document.layouts.map((layout) => ({
        ...layout,
        id: ids.layouts.get(layout.id) ?? layout.id,
        // What a viewport hides goes by the layer's id, and what is drawn on the sheet by the drawing's ids.
        viewports: layout.viewports.map((viewport) => (viewport.hiddenLayerIds
          ? { ...viewport, hiddenLayerIds: viewport.hiddenLayerIds.map((id) => ids.layers.get(id) ?? id) } : viewport)),
        elements: layout.elements.map((element) => renamed(element, ids)),
      })) } : null),
  }
}

/**
 * Every element of the model and of the layouts, by id, with where it is: they are numbered in one line, so one id on
 * two sheets, or on a sheet and in the model, is two new things as much as two shapes of the model are.
 */
function drawnKeys(document: EditorDocument): Keys {
  const sent = editorDocumentToBackendSaveInput(document)
  return new Map([
    ...sent.elements.map((element) => [element.id, `model ${elementKey(element)}`] as const),
    ...(sent.layouts ?? []).flatMap((layout) =>
      layout.elements.map((element) => [element.id, `${layout.id} ${elementKey(element)}`] as const)),
  ])
}

/** My document with new things whose ids the other side also used given ids of their own, and which were renamed. */
function withoutClashes(base: EditorDocument, mine: EditorDocument, theirs: EditorDocument):
  { document: EditorDocument; renames: Renames } {
  const none = (): Renames => ({ elements: new Map(), layers: new Map(), blocks: new Map(), dimensionStyles: new Map(),
    layouts: new Map() })
  const ids = none()
  for (const part of PARTS) {
    const [was, my, their] = [base, mine, theirs].map((document) => partKeys(document, part))
    ids[part] = freeIds(clashes(was, my, their), new Set([...was.keys(), ...my.keys(), ...their.keys()]), 1)
  }
  let next = renameDocument(mine, ids)
  // Elements are compared with their layers and blocks already renamed.
  const [was, my, their] = [base, next, theirs].map(drawnKeys)
  const elements = freeIds(clashes(was, my, their), new Set([...was.keys(), ...my.keys(), ...their.keys()]),
    mine.nextElementSeq)
  if (elements.size > 0) {
    next = renameDocument(next, { ...none(), elements })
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
  for (const part of PARTS) {
    const items = landed<{ id: string }>((document) => partKeys(document, part), from[part] ?? [], theirs[part] ?? [])
    if (items.length > 0) Object.assign(next, { [part]: items })
    else if (from[part]?.length) delete next[part]
  }
  if (next.layouts) {
    next.layouts = next.layouts.map((layout) => {
      const held = theirs.layouts?.find((one) => one.id === layout.id)
      return held ? {
        ...layout,
        elements: landed<EditorElement>((document) => sheetElementKeys(document, layout.id), layout.elements, held.elements),
        viewports: landed((document) => viewportKeys(document, layout.id), layout.viewports, held.viewports),
      } : layout
    })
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

/**
 * Each dimension without what following its shapes moves: the points it measures and its box. Two versions alike in this
 * differ only in where their shapes had gone.
 */
function ownKeys(document: EditorDocument): Keys {
  return new Map(editorDocumentToBackendSaveInput(document).elements.filter((element) => element.type === 'dimension')
    .map((element) => {
      const { x: _x, y: _y, width: _width, height: _height, layerId, geometry, ...rest } = element
      const { from: _from, to: _to, vertex: _vertex, ...words } = geometry
      return [element.id, stableJson({ ...rest, ...(layerId == null ? null : { layerId }), geometry: words })]
    }))
}

/**
 * The elements both changed, without the dimensions one side changed only by following its shapes: there the other side's
 * version is taken into `items`, to be measured again from the merged shapes.
 */
function beyondFollowing(base: EditorDocument, mine: EditorDocument, theirs: EditorDocument,
  merged: { items: EditorElement[]; conflicts: string[] }) {
  const following = new Set<string>(base.elements
    .filter((element) => element.type === 'dimension' && element.anchors).map((element) => element.id))
  if (!merged.conflicts.some((id) => following.has(id))) return merged
  const [was, my, their] = [base, mine, theirs].map(ownKeys)
  const items = [...merged.items]
  const conflicts = merged.conflicts.filter((id) => {
    if (!following.has(id)) return true
    // I only followed: theirs. They only followed: mine, which is in place already.
    if (my.get(id) !== was.get(id)) return their.get(id) !== was.get(id)
    const at = items.findIndex((element) => element.id === id)
    const given = theirs.elements.find((element) => element.id === id)
    items.splice(at < 0 ? items.length : at, at < 0 ? 0 : 1, ...(given ? [given] : []))
    return false
  })
  return { items, conflicts }
}

/**
 * A layout both changed, put together from its parts: its viewports and the elements on its paper by id, and each of its
 * other fields by itself. Null when both changed the same one of these differently.
 */
function mergeLayout(base: EditorDocument, mine: EditorDocument, theirs: EditorDocument, id: string): Layout | null {
  const [was, my, their] = [base, mine, theirs].map((document) => document.layouts?.find((layout) => layout.id === id))
  if (!was || !my || !their) return null
  const [wasSent, mySent, theirSent] = [base, mine, theirs].map((document) =>
    sentLayout(document, id) as unknown as Record<string, unknown>)

  const merged: Record<string, unknown> = { ...my }
  for (const field of new Set([...Object.keys(mySent), ...Object.keys(theirSent)])) {
    if (field === 'viewports' || field === 'elements') continue
    const [before, one, other] = [wasSent, mySent, theirSent].map((layout) => stableJson(layout[field]))
    if (one === other || other === before) continue
    if (one !== before) return null
    const value = (their as unknown as Record<string, unknown>)[field]
    if (value === undefined) delete merged[field]
    else merged[field] = value
  }

  // Viewports are numbered in their layout: two new ones with one number are both kept, mine under the next.
  const [wasPorts, myPorts, theirPorts] = [base, mine, theirs].map((document) => viewportKeys(document, id))
  const ports = freeIds(clashes(wasPorts, myPorts, theirPorts),
    new Set([...wasPorts.keys(), ...myPorts.keys(), ...theirPorts.keys()]), 1)
  const mineViewports = my.viewports.map((viewport) => (ports.has(viewport.id)
    ? { ...viewport, id: ports.get(viewport.id)! } : viewport))
  const viewports = mergeById(wasPorts, new Map([...myPorts].map(([port, key]) => {
    const renamedTo = ports.get(port)
    return renamedTo ? [renamedTo, stableJson({ ...JSON.parse(key), id: renamedTo })] : [port, key]
  })), theirPorts, mineViewports, their.viewports)
  // As in the model: a dimension that only followed its shapes is measured again from the merged ones.
  const sheet = (document: EditorDocument, layout: Layout): EditorDocument => ({ ...document, elements: layout.elements })
  const elements = beyondFollowing(sheet(base, was), sheet(mine, my), sheet(theirs, their), mergeById<EditorElement>(
    sheetElementKeys(base, id), sheetElementKeys(mine, id), sheetElementKeys(theirs, id), my.elements, their.elements))
  if (viewports.conflicts.length > 0 || elements.conflicts.length > 0) return null

  return {
    ...(merged as unknown as Layout),
    viewports: viewports.items,
    elements: updateAnchoredDimensions(sheet(base, was),
      sheet(mine, { ...my, elements: elements.items.sort((a, b) => a.order - b.order) })).elements,
  }
}

/**
 * The merged layouts with no name twice, which the server refuses: a layout I made or renamed to what someone else's is
 * called gets a number after its name. Names are told apart as the editor tells them, without regard to case.
 */
function distinctNames(base: EditorDocument, mine: EditorDocument, theirs: EditorDocument, layouts: readonly Layout[]) {
  const nameIn = (document: EditorDocument, id: string) => document.layouts?.find((layout) => layout.id === id)?.name
  const taken = new Set(layouts.map((layout) => layout.name.toUpperCase()))
  return layouts.map((layout) => {
    const iNamedIt = nameIn(mine, layout.id) === layout.name && nameIn(base, layout.id) !== layout.name
    const theirsToo = iNamedIt && layouts.some((other) => other.id !== layout.id
      && other.name.toUpperCase() === layout.name.toUpperCase() && nameIn(theirs, other.id) === other.name)
    if (!theirsToo) return layout
    let number = 2
    while (taken.has(`${layout.name} ${number}`.toUpperCase())) number += 1
    taken.add(`${layout.name} ${number}`.toUpperCase())
    return { ...layout, name: `${layout.name} ${number}` }
  })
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
  const elements = beyondFollowing(base, mine, theirs, mergeById<EditorElement>(elementKeys(base), elementKeys(mine),
    elementKeys(theirs), mine.elements, theirs.elements))
  const conflicts = [...elements.conflicts]
  const document: EditorDocument = {
    ...mine,
    elements: elements.items.sort((a, b) => a.order - b.order),
    // The server keeps the larger of the two.
    nextElementSeq: mine.nextElementSeq,
  }

  for (const part of PARTS) {
    const merged = mergeById<{ id: string }>(partKeys(base, part), partKeys(mine, part), partKeys(theirs, part),
      mine[part] ?? [], theirs[part] ?? [])
    // Two people on one sheet are in conflict only where they changed the same thing of it.
    if (part === 'layouts') {
      merged.conflicts = merged.conflicts.filter((id) => {
        const together = mergeLayout(base, mine, theirs, id)
        if (together) merged.items = merged.items.map((item) => (item.id === id ? together : item))
        return !together
      })
    }
    if (merged.conflicts.length > 0) conflicts.push(part)
    if (merged.items.length > 0) Object.assign(document, { [part]: merged.items })
    // A save without layouts keeps the stored ones, so that the last one gone has to be said with an empty list.
    else if (part === 'layouts' && (mine.layouts || theirs.layouts)) document.layouts = []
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
  if (document.layouts) {
    const named = distinctNames(base, mine, theirs, document.layouts)
    if (named.some((layout, index) => layout !== document.layouts![index])) document.layouts = named
  }
  // A dimension of one side and its shape moved by the other are put together here.
  return { document: updateAnchoredDimensions(base, document), conflicts, renames }
}

export type SaveLimit = 'blocks-too-large' | 'layouts-too-large' | 'layers-too-large' | 'drawing-too-large'

/**
 * The limit of the server a drawing is over, or null. Blocks count on their own; layers and fields the server does not
 * know count together; and everything counts toward the limit of the drawing (ADR-042).
 */
export function overSaveLimit(document: EditorDocument): SaveLimit | null {
  const saved = editorDocumentToBackendSaveInput(document)
  const size = (value: unknown) => value === undefined ? 0 : new TextEncoder().encode(
    typeof value === 'string' ? value : JSON.stringify(value)).length
  if (size(saved.blocks) > MAX_BLOCK_BYTES) return 'blocks-too-large'
  if (size(saved.layouts) > MAX_LAYOUT_BYTES) return 'layouts-too-large'
  const elementKnown = new Set(['id', 'type', 'x', 'y', 'width', 'height', 'rotation', 'opacity', 'parentId', 'locked',
    'hidden', 'order', 'geometry', 'style', 'layerId', 'byLayer'])
  const documentExtra = document.extra ? size(document.extra) : 0
  // The server does not know dimension styles, so they count with the layers.
  let carried = size(saved.layers) + size(saved.dimensionStyles) + documentExtra
  let total = carried + size(saved.blocks) + size(saved.layouts)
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
