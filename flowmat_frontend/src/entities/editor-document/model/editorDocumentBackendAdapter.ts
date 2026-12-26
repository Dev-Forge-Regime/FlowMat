// FlowMat's backend editor-document format and its conversion to the editor model. It lives with FlowMat's API, not in
// the editor library: the library knows nothing of FlowMat's endpoints, versions or storage.
import {
  fromSerializedEditorDocument,
  toSerializedEditorDocument,
  type BlockDefinition,
  type ByLayer,
  type Camera,
  type DimensionStyleDefinition,
  type EditorDocument,
  type EditorElement,
  type EditorElementType,
  type EditorLayer,
  type Layout,
  type LengthUnit,
  type SerializedEditorDocument,
  type SerializedEditorElement,
} from '@dev-forge-regime/flowmat-editor'
import { refuseNewerDrawing } from './newerDrawing'

/** The drawing's own settings (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md, "CAD 내용"). */
export interface BackendEditorDocumentSettings {
  units?: LengthUnit
  drawingScale?: number
  layers?: EditorLayer[]
  blocks?: BackendEditorBlockDto[]
  /** The API keeps these as a field it does not know. */
  dimensionStyles?: DimensionStyleDefinition[]
  /** Left out, a save keeps the stored ones; an empty list says they were removed. */
  layouts?: BackendEditorLayoutDto[]
}

/** A layout (a sheet of paper). Its elements have the shape the API gives elements. */
export type BackendEditorLayoutDto = Omit<Layout, 'elements'> & { elements: BackendEditorElementInput[] }

/** A block definition. Its elements have the shape the API gives elements. */
export interface BackendEditorBlockDto {
  id: string
  name: string
  base: { x: number; y: number }
  elements: BackendEditorElementInput[]
}

/** Fields the server does not know are also given back beside these, and are written back unchanged. */
export interface BackendEditorDocumentDto extends BackendEditorDocumentSettings {
  schemaVersion: number
  camera: Camera
  nextElementSeq: number
  version: number
  versionNonce: number
  elements: BackendEditorElementDto[]
}

export interface BackendEditorElementDto {
  id: string
  type: EditorElement['type']
  x: number
  y: number
  width: number
  height: number
  rotation: number
  opacity: number
  parentId: string | null
  locked: boolean
  hidden: boolean
  order: number
  geometry: Record<string, unknown>
  style: unknown
  layerId?: string | null
  byLayer?: ByLayer
  version: number
  versionNonce: number
}

export interface BackendEditorDocumentSaveInput extends BackendEditorDocumentSettings {
  expectedVersion: number
  schemaVersion: number
  camera: Camera
  nextElementSeq: number
  elements: BackendEditorElementInput[]
}

export type BackendEditorElementInput = Omit<BackendEditorElementDto, 'version' | 'versionNonce'>

/**
 * One element change (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md): an addition (no `baseVersion`), a
 * replacement edited from `baseVersion`, or a deletion of `deleteId` edited from `baseVersion`.
 */
export type BackendEditorElementChange =
  | { element: BackendEditorElementInput; baseVersion?: number }
  | { deleteId: string; baseVersion: number }

export interface BackendEditorElementChangesInput {
  changes: BackendEditorElementChange[]
  nextElementSeq: number
}

/** A document as the server last gave it, with each element's version beside it. */
export type ServerEditorDocument = EditorDocument & { elementVersions: Readonly<Record<string, number>> }

/** Documents the server gave, as opposed to drafts made from them on screen. */
const fromServer = new WeakSet<object>()

/** Whether the document is one the server gave (so its element versions are the server's), not a draft made from it. */
export function isServerEditorDocument(document: EditorDocument | undefined | null): document is ServerEditorDocument {
  return document != null && fromServer.has(document)
}

/**
 * What changed between the server's document and an edited one, as element changes: elements that are new, that differ,
 * or that are gone, each with the server version it was edited from. Elements alike in both are left out.
 */
export function editorElementChanges(base: ServerEditorDocument, next: EditorDocument): BackendEditorElementChangesInput {
  const before = new Map(toSerializedEditorDocument(base).elements.map((element) => {
    const input = serializedElementToBackendInput(element)
    return [input.id, input] as const
  }))
  const changes: BackendEditorElementChange[] = []
  const seen = new Set<string>()
  for (const element of toSerializedEditorDocument(next).elements) {
    const input = serializedElementToBackendInput(element)
    seen.add(input.id)
    const was = before.get(input.id)
    if (!was) changes.push({ element: input })
    else if (stableJson(was) !== stableJson(input)) {
      changes.push({ element: input, baseVersion: base.elementVersions[input.id] ?? 0 })
    }
  }
  for (const id of before.keys()) {
    if (!seen.has(id)) changes.push({ deleteId: id, baseVersion: base.elementVersions[id] ?? 0 })
  }
  return { changes, nextElementSeq: Math.max(base.nextElementSeq, next.nextElementSeq) }
}

export function editorDocumentToBackendSaveInput(doc: EditorDocument): BackendEditorDocumentSaveInput {
  const serialized = toSerializedEditorDocument(doc)
  return {
    // Fields of the document this version does not know go back where they were: a full save replaces the document.
    ...unknownFields(serialized, DOCUMENT_KEYS),
    expectedVersion: doc.version ?? 0,
    schemaVersion: serialized.schemaVersion,
    camera: serialized.camera,
    nextElementSeq: serialized.nextElementSeq,
    elements: serialized.elements.map(serializedElementToBackendInput),
    ...(serialized.units === undefined ? null : { units: serialized.units }),
    ...(serialized.drawingScale === undefined ? null : { drawingScale: serialized.drawingScale }),
    ...(serialized.layers === undefined ? null : { layers: serialized.layers }),
    ...(serialized.blocks === undefined ? null : { blocks: serialized.blocks.map(blockToBackend) }),
    ...(serialized.dimensionStyles === undefined ? null : { dimensionStyles: serialized.dimensionStyles }),
    ...(serialized.layouts === undefined ? null : { layouts: serialized.layouts.map(layoutToBackend) }),
  }
}

export function backendDtoToEditorDocument(dto: BackendEditorDocumentDto): ServerEditorDocument {
  refuseNewerDrawing(dto.schemaVersion)
  const serialized = {
    ...unknownFields(dto, DOCUMENT_KEYS),
    schemaVersion: dto.schemaVersion,
    selectedIds: [],
    camera: {
      ...dto.camera,
      x: readNumber(dto.camera.x),
      y: readNumber(dto.camera.y),
      zoom: readNumber(dto.camera.zoom),
    },
    nextElementSeq: dto.nextElementSeq,
    elements: dto.elements.map(backendElementToSerialized),
    ...(dto.units == null ? null : { units: dto.units }),
    ...(dto.drawingScale == null ? null : { drawingScale: dto.drawingScale }),
    ...(dto.layers == null ? null : { layers: dto.layers }),
    ...(dto.blocks == null ? null : { blocks: dto.blocks.map(blockFromBackend) }),
    ...(dto.dimensionStyles == null ? null : { dimensionStyles: dto.dimensionStyles }),
    ...(dto.layouts == null ? null : { layouts: dto.layouts.map(layoutFromBackend) }),
  } as SerializedEditorDocument
  const document: ServerEditorDocument = {
    ...fromSerializedEditorDocument(serialized),
    version: dto.version,
    elementVersions: Object.fromEntries(dto.elements.map((element) => [element.id, element.version])),
  }
  fromServer.add(document)
  return document
}

/** The document with its elements as they read after a save and a load, so two of them compare by what they hold. */
export function asStored(document: EditorDocument): EditorDocument {
  const elements = toSerializedEditorDocument({ ...document, selectedIds: [] }).elements
    .map(serializedElementToBackendInput)
    .map((element) => backendElementToSerialized(element.layerId === null ? { ...element, layerId: undefined } : element))
  return { ...document, elements: elements as unknown as EditorElement[] }
}

/** The fields an element of each type keeps in the API's `geometry`; the editor has them on the element itself. */
const GEOMETRY_KEYS: Record<EditorElementType, readonly string[]> = {
  rectangle: ['cornerRadius'],
  ellipse: [],
  polygon: ['points', 'closed'],
  line: ['start', 'end', 'startBinding', 'endBinding'],
  freehand: ['points'],
  text: ['text', 'wrapWidth', 'lineSpacing', 'align'],
  group: ['childIds'],
  dimension: ['kind', 'axis', 'vertex', 'from', 'to', 'offset', 'text', 'precision', 'anchors', 'styleId'],
  // `spline` is what the points are a curve of: left out, the saved curve would be a plain polyline.
  polyline: ['points', 'closed', 'spline'],
  insert: ['blockId', 'scale', 'mirrored', 'attributes'],
  leader: ['points', 'text', 'arrow', 'styleId', 'branches', 'frame'],
  point: [],
  xline: ['points'],
  ray: ['points'],
  table: ['columns', 'rows', 'cells'],
  wipeout: ['points', 'frame'],
  // Which file of the host's an underlay shows, and that file's size.
  image: ['source', 'pixels'],
}

const ELEMENT_KEYS = ['id', 'type', 'x', 'y', 'width', 'height', 'rotation', 'opacity', 'parentId', 'locked', 'hidden', 'order'] as const
/** What a response adds to an element or a document: never sent back. */
const RESPONSE_KEYS = ['version', 'versionNonce'] as const
const DOCUMENT_KEYS = new Set<string>(['schemaVersion', 'camera', 'nextElementSeq', 'elements', 'selectedIds',
  'units', 'drawingScale', 'layers', 'blocks', 'dimensionStyles',
  'layouts', ...RESPONSE_KEYS])

function unknownFields(value: object, known: ReadonlySet<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([key, field]) => !known.has(key) && field !== undefined))
}

function pickDefined(source: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]))
}

function serializedElementToBackendInput(element: SerializedEditorElement): BackendEditorElementInput {
  const source = element as unknown as Record<string, unknown>
  const geometryKeys = GEOMETRY_KEYS[element.type]
  const known = new Set<string>([...ELEMENT_KEYS, ...geometryKeys, ...RESPONSE_KEYS, 'style', 'layerId', 'byLayer',
    'geometryExtra'])
  return {
    ...unknownFields(source, known),
    ...(pickDefined(source, ELEMENT_KEYS) as Pick<BackendEditorElementInput, typeof ELEMENT_KEYS[number]>),
    geometry: {
      ...asRecord(source.geometryExtra),
      ...pickDefined(source, geometryKeys),
      // A line says when it is bound to nothing.
      ...(element.type === 'line'
        ? { startBinding: element.startBinding ?? null, endBinding: element.endBinding ?? null }
        : null),
    },
    // Groups and inserts have no look of their own; the server gives them an empty one, so send that.
    style: element.type === 'group' || element.type === 'insert' ? {} : source.style,
    ...(element.layerId === undefined ? null : { layerId: element.layerId }),
    ...(element.byLayer === undefined ? null : { byLayer: element.byLayer }),
  }
}

/** The editor checks the result, so wrong values are refused there rather than here. */
function backendElementToSerialized(element: BackendEditorElementInput): SerializedEditorElement {
  const source = element as unknown as Record<string, unknown>
  const type = element.type
  const geometry = asRecord(element.geometry)
  const geometryKeys = GEOMETRY_KEYS[type] ?? []
  const otherGeometry = unknownFields(geometry, new Set(geometryKeys))
  const known = new Set<string>([...ELEMENT_KEYS, ...RESPONSE_KEYS, 'geometry', 'style'])
  return {
    ...unknownFields(source, known),
    ...pickDefined(geometry, geometryKeys),
    ...(Object.keys(otherGeometry).length === 0 ? null : { geometryExtra: otherGeometry }),
    ...pickDefined(source, ELEMENT_KEYS),
    ...(type === 'rectangle' ? { cornerRadius: readNumber(geometry.cornerRadius, 0) } : null),
    ...(type === 'line'
      ? { startBinding: geometry.startBinding ?? null, endBinding: geometry.endBinding ?? null }
      : null),
    ...(type === 'group' ? null : { style: asRecord(element.style) }),
  } as unknown as SerializedEditorElement
}

function blockToBackend(block: BlockDefinition): BackendEditorBlockDto {
  return { ...block, elements: (block.elements as unknown as SerializedEditorElement[]).map(serializedElementToBackendInput) }
}

function blockFromBackend(block: BackendEditorBlockDto): BlockDefinition {
  return { ...block, elements: block.elements.map(backendElementToSerialized) as unknown as EditorElement[] }
}

function layoutToBackend(layout: Layout): BackendEditorLayoutDto {
  return { ...layout, elements: (layout.elements as unknown as SerializedEditorElement[]).map(serializedElementToBackendInput) }
}

function layoutFromBackend(layout: BackendEditorLayoutDto): Layout {
  return { ...layout, elements: layout.elements.map(backendElementToSerialized) as unknown as EditorElement[] }
}

/** JSON with object keys in one order, so that a value rebuilt on the way is not taken for a change. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return item
    const record = item as Record<string, unknown>
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]))
  })
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function readNumber(value: unknown, fallback?: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (fallback !== undefined) return fallback
  throw new Error('Expected finite number in backend editor document.')
}
