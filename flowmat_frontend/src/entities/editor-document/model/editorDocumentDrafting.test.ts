import { describe, expect, it } from 'vitest'
import { createRectangleElement, splinePoints, toElementId, type EditorElement } from '@dev-forge-regime/flowmat-editor'
import {
  backendDtoToEditorDocument,
  editorDocumentToBackendSaveInput,
  editorElementChanges,
} from './editorDocumentBackendAdapter'
import { asSaved, draftingDrawingDto } from './draftingDrawing.fixture'
import { NewerDrawingError } from './newerDrawing'

/** Units, scale, layers, blocks and the drafting element types (ADR-042, "CAD 내용"). */
describe('a drawing with drafting content', () => {
  it('saves the whole of what the server gave: a full save replaces the document, so nothing may be left out', () => {
    expect(editorDocumentToBackendSaveInput(backendDtoToEditorDocument(draftingDrawingDto())))
      .toStrictEqual(asSaved(draftingDrawingDto()))
  })

  it('has the block, insert, dimension and polyline fields on the editor elements', () => {
    const doc = backendDtoToEditorDocument(draftingDrawingDto())
    const byId = new Map(doc.elements.map((element) => [String(element.id), element]))
    expect(doc).toMatchObject({ units: 'mm', drawingScale: 100, extra: { paper: { size: 'A1' } } })
    expect(doc.blocks?.[0].elements[1]).toMatchObject({ type: 'insert', blockId: 'gone', scale: 1 })
    expect(byId.get('shape-2')).toMatchObject({ kind: 'linear', axis: 'horizontal', offset: 30, text: 'W' })
    expect(byId.get('shape-3')).toMatchObject({ points: [{ x: 0, y: 0, bulge: 0.5 }, { x: 100, y: 50 }] })
    expect(byId.get('insert-4')).toMatchObject({ blockId: 'block-1', scale: 2, mirrored: true })
    expect(byId.get('shape-1')).toMatchObject({ layerId: 'walls', byLayer: { color: true }, tag: 'A-1' })
  })

  it('does not take the versions a response adds for fields of the drawing', () => {
    const doc = backendDtoToEditorDocument(draftingDrawingDto())
    expect(doc.extra).toEqual({ paper: { size: 'A1' } })
    for (const element of doc.elements) {
      expect(element).not.toHaveProperty('version')
      expect(element).not.toHaveProperty('versionNonce')
    }
  })

  it('sends only the element that changed, with its layer and unknown fields', () => {
    const base = backendDtoToEditorDocument(draftingDrawingDto())
    const next = {
      ...base,
      elements: base.elements.map((element) => (element.id === 'shape-1' ? { ...element, x: 99 } as EditorElement : element)),
    }
    const { changes } = editorElementChanges(base, next)
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ baseVersion: 1,
      element: { id: 'shape-1', x: 99, layerId: 'walls', byLayer: { color: true, lineWeight: true }, tag: 'A-1' } })
  })

  it('has nothing to send for a copy of the same drawing, whatever order the fields are in', () => {
    const base = backendDtoToEditorDocument(draftingDrawingDto())
    const reordered = base.elements.map((element) => {
      const { style, ...rest } = element as EditorElement & { style?: object }
      return (style ? { style: Object.fromEntries(Object.entries(style).reverse()), ...rest } : rest) as EditorElement
    })
    expect(editorElementChanges(base, { ...base, elements: reordered }).changes).toEqual([])
  })

  it('writes a new plain drawing as before, without any of the drafting fields', () => {
    const doc = backendDtoToEditorDocument({ schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1,
      version: 0, versionNonce: 0, elements: [] })
    const saved = editorDocumentToBackendSaveInput({ ...doc,
      elements: [createRectangleElement({ id: toElementId('shape-1'), x: 0, y: 0, width: 10, height: 10 })] })
    expect(Object.keys(saved).sort()).toEqual(['camera', 'elements', 'expectedVersion', 'nextElementSeq', 'schemaVersion'])
    expect(saved.schemaVersion).toBe(1)
    expect(Object.keys(saved.elements[0])).not.toContain('layerId')
  })

  it('keeps a text\'s lines, width and alignment, and a block\'s attribute definitions', () => {
    const dto = draftingDrawingDto()
    dto.elements.push({ ...dto.elements[0], id: 'shape-8', type: 'text', layerId: null, byLayer: undefined,
      geometry: { text: 'first\nsecond', wrapWidth: 120, lineSpacing: 1.5, align: 'center' },
      style: { color: '#111827', fontFamily: 'sans-serif', fontSize: 14, fontWeight: 400, opacity: 1 } })
    dto.blocks![0] = { ...dto.blocks![0],
      attributeDefinitions: [{ tag: 'NUMBER', prompt: 'Equipment number', default: '', at: { x: 0, y: 10 }, fontSize: 8,
        visible: true }] } as never
    const doc = backendDtoToEditorDocument(dto)
    expect(doc.elements.find((element) => element.id === 'shape-8'))
      .toMatchObject({ text: 'first\nsecond', wrapWidth: 120, lineSpacing: 1.5, align: 'center' })
    const saved = editorDocumentToBackendSaveInput(doc)
    expect(saved.elements.find((element) => element.id === 'shape-8')?.geometry)
      .toEqual({ text: 'first\nsecond', wrapWidth: 120, lineSpacing: 1.5, align: 'center' })
    expect(saved.blocks?.[0]).toMatchObject({ attributeDefinitions: [{ tag: 'NUMBER' }] })
  })
})

/** The drafting drawing with a leader of its own and one inside its block. */
function withLeaders() {
  const dto = draftingDrawingDto()
  const geometry = { points: [{ x: 0, y: 0 }, { x: 60, y: -40 }], text: 'M8\n4 holes', arrow: 'none' }
  const leader = { ...dto.elements[1], id: 'leader-8', type: 'leader' as const, order: 8, geometry }
  dto.elements.push(leader)
  const { version: _version, versionNonce: _nonce, ...part } = leader
  dto.blocks![0].elements.push({ ...part, id: 'leader-3', order: 3 })
  return { ...dto, schemaVersion: 3 }
}

describe('a drawing with leaders', () => {
  it('reads version 3 and writes back all of it, in the drawing and in a block', () => {
    const doc = backendDtoToEditorDocument(withLeaders())
    expect(doc.elements.find((element) => element.id === 'leader-8'))
      .toMatchObject({ type: 'leader', text: 'M8\n4 holes', arrow: 'none', points: [{ x: 0, y: 0 }, { x: 60, y: -40 }] })
    expect(editorDocumentToBackendSaveInput(doc)).toStrictEqual(asSaved(withLeaders()))
    expect(editorElementChanges(doc, doc).changes).toEqual([])
  })

  it('is version 2 again once the last leader is gone', () => {
    const doc = backendDtoToEditorDocument(withLeaders())
    const blocks = doc.blocks!.map((block) => ({ ...block, elements: block.elements.filter((element) => element.type !== 'leader') }))
    expect(editorDocumentToBackendSaveInput({ ...doc, blocks }).schemaVersion).toBe(3)
    expect(editorDocumentToBackendSaveInput({ ...doc, blocks,
      elements: doc.elements.filter((element) => element.type !== 'leader') }).schemaVersion).toBe(2)
  })
})

describe('points, construction lines and splines', () => {
  const STYLE = { stroke: '#111827', strokeWidth: 1, strokeStyle: 'solid', opacity: 1, startArrow: 'none', endArrow: 'none' }
  function dto() {
    const given = draftingDrawingDto()
    const add = (id: string, type: string, geometry: Record<string, unknown>) => given.elements.push({ ...given.elements[0], id,
      type: type as never, order: given.elements.length + 1, geometry, style: STYLE, layerId: undefined, byLayer: undefined })
    add('point-1', 'point', {})
    add('xline-1', 'xline', { points: [{ x: 0, y: 0 }, { x: 10, y: 6 }] })
    add('ray-1', 'ray', { points: [{ x: 0, y: 0 }, { x: -10, y: 6 }] })
    // The points of a spline are those of its curve; the editor lets go of a definition they do not match.
    const spline = { degree: 3, fit: [{ x: 0, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 0 }] }
    add('spline-1', 'polyline', { points: splinePoints(spline, false)!, closed: false, spline })
    given.elements[given.elements.length - 1].style = { ...STYLE, fill: 'none' }
    return { ...given, schemaVersion: 4 }
  }

  it('reads them and writes them back, a spline still a spline', () => {
    const doc = backendDtoToEditorDocument(dto())
    expect(doc.elements.find((element) => element.id === 'spline-1')).toHaveProperty('spline.fit')
    const saved = editorDocumentToBackendSaveInput(doc)
    expect(saved.schemaVersion).toBe(4)
    for (const id of ['point-1', 'xline-1', 'ray-1', 'spline-1']) {
      expect(saved.elements.find((element) => element.id === id)?.geometry)
        .toEqual(dto().elements.find((element) => element.id === id)?.geometry)
    }
    expect(editorElementChanges(doc, doc).changes).toEqual([])
  })

  it('refuses a drawing of a later version than it reads, saying to load the page again', () => {
    expect(() => backendDtoToEditorDocument({ ...dto(), schemaVersion: 7 })).toThrow(NewerDrawingError)
  })
})

describe('a table', () => {
  const geometry = { columns: [40, 60], rows: [20, 20], cells: [{ row: 0, col: 0, colSpan: 2, text: '부품표', align: 'center' },
    { row: 1, col: 1, text: '2\n개' }] }
  function dto() {
    const given = draftingDrawingDto()
    const style = { ...(given.elements[1].style as object), fill: '#ffffff' }
    given.elements.push({ ...given.elements[0], id: 'table-1', type: 'table' as never, order: 9, width: 100, height: 40, geometry,
      style, layerId: undefined, byLayer: undefined })
    return { ...given, schemaVersion: 5 }
  }

  it('is read and written back with its columns, rows, merged cells and fill', () => {
    const doc = backendDtoToEditorDocument(dto())
    expect(doc.elements.find((element) => element.id === 'table-1')).toMatchObject({ type: 'table', ...geometry })
    const saved = editorDocumentToBackendSaveInput(doc)
    expect(saved.schemaVersion).toBe(5)
    const table = saved.elements.find((element) => element.id === 'table-1')!
    expect(table.geometry).toEqual(geometry)
    expect(table.style).toEqual(dto().elements[dto().elements.length - 1].style)
    expect(editorElementChanges(doc, doc).changes).toEqual([])
  })
})
