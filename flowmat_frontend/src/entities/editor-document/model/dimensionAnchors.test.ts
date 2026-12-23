import { describe, expect, it } from 'vitest'
import {
  anchorAt,
  createDimensionElement,
  createRectangleElement,
  toElementId,
  updateAnchoredDimensions,
  type DimensionElement,
  type EditorDocument,
  type EditorElement,
} from '@dev-forge-regime/flowmat-editor'
import {
  backendDtoToEditorDocument,
  editorDocumentToBackendSaveInput,
  editorElementChanges,
  type BackendEditorDocumentDto,
  type ServerEditorDocument,
} from './editorDocumentBackendAdapter'
import { mergeDrawings } from './drawingMerge'

/** Dimensions that follow their shapes (`dimension.anchors`), through saving and merging. */

/** The server's answer holding this drawing, as a save of it would be stored. */
function stored(document: EditorDocument): ServerEditorDocument {
  const { expectedVersion, elements, ...rest } = editorDocumentToBackendSaveInput(document)
  return backendDtoToEditorDocument(structuredClone({ ...rest, version: expectedVersion + 1, versionNonce: 1,
    elements: elements.map((element) => ({ ...element, version: 1, versionNonce: 1 })) }) as BackendEditorDocumentDto)
}

const empty = () => backendDtoToEditorDocument({ schemaVersion: 2, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1,
  version: 1, versionNonce: 1, units: 'mm', elements: [] })

const box = (id: string, x: number) =>
  createRectangleElement({ id: toElementId(id), x, y: 0, width: 100, height: 50, order: 1 })

/** A horizontal dimension from the top right corner of one rectangle to the top left corner of another. */
function between(document: EditorDocument, id: string, left: string, right: string): DimensionElement {
  const corner = (element: string, x: number) => anchorAt(document, toElementId(element), { x, y: 0 })!
  const one = document.elements.find((element) => element.id === left)!
  const other = document.elements.find((element) => element.id === right)!
  const from = { x: one.x + one.width, y: 0 }
  const to = { x: other.x, y: 0 }
  const made = createDimensionElement({ id: toElementId(id), kind: 'linear', axis: 'horizontal', from, to, offset: -20,
    order: 3 })
  return { ...made, anchors: { from: corner(left, from.x), to: corner(right, to.x) } }
}

const with_ = (document: EditorDocument, ...added: EditorElement[]) => ({ ...document, elements: [...document.elements, ...added] })
/** An edit as the editor makes it: the change, and what hangs on it measured again. */
const edit = (document: EditorDocument, change: (element: EditorElement) => EditorElement) =>
  updateAnchoredDimensions(document, { ...document, elements: document.elements.map(change) })
const move = (document: EditorDocument, id: string, x: number) =>
  edit(document, (element) => (element.id === id ? { ...element, x } : element))

/** The canvas coordinates of a dimension's two points. */
function measured(document: EditorDocument, id = 'shape-3') {
  const dimension = document.elements.find((element) => element.id === id) as DimensionElement
  return [dimension.x + dimension.from.x, dimension.x + dimension.to.x]
}

/** Two rectangles, 100 apart, and the dimension of the gap between them. */
function drawing() {
  const two = stored(with_(empty(), box('shape-1', 0), box('shape-2', 200)))
  return stored(with_(two, between(two, 'shape-3', 'shape-1', 'shape-2')))
}

describe('a dimension that follows its shapes', () => {
  it('keeps what it follows through saving and opening again', () => {
    const opened = drawing()
    const dimension = opened.elements[2] as DimensionElement
    expect(dimension.anchors).toEqual({ from: { elementId: 'shape-1', grip: expect.any(String) },
      to: { elementId: 'shape-2', grip: expect.any(String) } })
    expect(editorDocumentToBackendSaveInput(opened).elements[2].geometry).toHaveProperty('anchors')
    expect(editorElementChanges(opened, stored(opened)).changes).toEqual([])
    expect(editorDocumentToBackendSaveInput(opened).schemaVersion).toBe(2)
  })

  it('goes with its shape as one set of changes', () => {
    const opened = drawing()
    const { changes } = editorElementChanges(opened, move(opened, 'shape-2', 300))
    expect(changes.map((change) => 'element' in change && change.element.id)).toEqual(['shape-2', 'shape-3'])
  })

  it('measures both shapes where two people each moved one', () => {
    const opened = drawing()
    const theirs = stored(move(opened, 'shape-1', -50))

    const { document, conflicts } = mergeDrawings(opened, move(opened, 'shape-2', 300), theirs)

    expect(conflicts).toEqual([])
    expect(measured(document)).toEqual([50, 300])
  })

  it('takes their change of its own and follows my shape', () => {
    const opened = drawing()
    const theirs = stored(edit(opened, (element) => (element.type === 'dimension' ? { ...element, text: 'GAP' } : element)))

    const { document, conflicts } = mergeDrawings(opened, move(opened, 'shape-2', 300), theirs)

    expect(conflicts).toEqual([])
    expect(document.elements[2]).toMatchObject({ text: 'GAP' })
    expect(measured(document)).toEqual([100, 300])
  })

  it('keeps my change of its own and follows their shape', () => {
    const opened = drawing()
    const theirs = stored(move(opened, 'shape-2', 300))
    const mine = edit(opened, (element) => (element.type === 'dimension' ? { ...element, text: 'GAP' } : element))

    const { document, conflicts } = mergeDrawings(opened, mine, theirs)

    expect(conflicts).toEqual([])
    expect(document.elements[2]).toMatchObject({ text: 'GAP' })
    expect(measured(document)).toEqual([100, 300])
  })

  it('still stops where both changed the dimension itself', () => {
    const opened = drawing()
    const say = (text: string) => edit(opened, (element) => (element.type === 'dimension' ? { ...element, text } : element))

    expect(mergeDrawings(opened, say('A'), stored(say('B'))).conflicts).toEqual(['shape-3'])
  })

  it('follows a shape that moved while the dimension was being made', () => {
    const opened = stored(with_(empty(), box('shape-1', 0), box('shape-2', 200)))
    const mine = with_(opened, between(opened, 'shape-3', 'shape-1', 'shape-2'))

    const { document } = mergeDrawings(opened, mine, stored(move(opened, 'shape-2', 300)))

    expect(measured(document)).toEqual([100, 300])
  })

  it('follows my shape when the dimension is theirs and new', () => {
    const opened = stored(with_(empty(), box('shape-1', 0), box('shape-2', 200)))
    const theirs = stored(with_(opened, between(opened, 'shape-3', 'shape-1', 'shape-2')))

    const { document } = mergeDrawings(opened, move(opened, 'shape-2', 300), theirs)

    expect(measured(document)).toEqual([100, 300])
  })

  it('points at the new id of a shape of mine that was given the same id as theirs', () => {
    const opened = stored(with_(empty(), box('shape-1', 0)))
    const added = with_(opened, box('shape-2', 200))
    const mine = with_(added, between(added, 'shape-3', 'shape-1', 'shape-2'))
    const theirs = stored(with_(opened, box('shape-2', 500)))

    const { document, renames } = mergeDrawings(opened, mine, theirs)

    const renamed = renames.elements.get('shape-2')!
    const dimension = document.elements.find((element) => element.type === 'dimension') as DimensionElement
    expect(dimension.anchors?.to?.elementId).toBe(renamed)
    expect(measured(document, dimension.id)).toEqual([100, 200])
  })
})
