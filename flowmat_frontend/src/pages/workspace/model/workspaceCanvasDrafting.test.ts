import { describe, expect, it } from 'vitest'
import { createLeaderElement, toElementId, type EditorDocument, type ElementId } from '@dev-forge-regime/flowmat-editor'
import {
  backendDtoToEditorDocument,
  editorDocumentToBackendSaveInput,
  editorElementChanges,
} from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import { asSaved, draftingDrawingDto } from '../../../entities/editor-document/model/draftingDrawing.fixture'
import {
  canvasReadOnlyIds,
  draggedDocuments,
  duplicateEditorElements,
  patchEditorElement,
  reorderEditorElements,
  restoreCanvasSnapshot,
} from './workspaceEditorDocument'

/**
 * The workflow canvas edits the plain shapes of a drawing made in the drawing screen. Whatever it saves, the dimensions,
 * blocks, layers and units must stay.
 */
describe('the canvas and a drawing with drafting content', () => {
  const load = () => backendDtoToEditorDocument(draftingDrawingDto())
  const ids = (...names: string[]) => names.map(toElementId)
  const shape1 = ids('shape-1')
  const move = (doc: EditorDocument, selectedIds: readonly ElementId[]) => draggedDocuments(
    { type: 'move', start: { x: 0, y: 0 }, base: { backendDocument: doc,
      annotationDocument: { ...doc, elements: [] }, selectedIds } },
    { x: 8, y: 8 }, { x: 8, y: 8 }).backendDocument!
  /** The full save keeps everything but the one edited element as the server gave it. */
  const expectOthersKept = (next: EditorDocument, edited: string[]) => {
    const saved = editorDocumentToBackendSaveInput(next)
    const given = asSaved(draftingDrawingDto())
    expect({ ...saved, elements: [], nextElementSeq: 0 }).toStrictEqual({ ...given, elements: [], nextElementSeq: 0 })
    for (const element of given.elements.filter((item) => !edited.includes(item.id))) {
      expect(saved.elements).toContainEqual(element)
    }
  }

  it('leaves alone what only the drawing screen can edit, and elements of hidden or locked layers', () => {
    expect([...canvasReadOnlyIds(load())].sort()).toEqual(['insert-4', 'shape-2', 'shape-3', 'shape-5', 'shape-6'])
  })

  it('leaves a leader alone, and copies it whole where the drawing is copied', () => {
    const doc = load()
    const leader = createLeaderElement({ id: toElementId('leader-9'), points: [{ x: 0, y: 0 }, { x: 60, y: -40 }], text: 'M8',
      order: 9 })
    const next = { ...doc, elements: [...doc.elements, leader] }
    expect(canvasReadOnlyIds(next).has(leader.id)).toBe(true)
    // Undoing my move leaves it as it was.
    expect(restoreCanvasSnapshot(move(next, shape1), move(next, shape1), next).elements).toContainEqual(leader)
    expect(move(next, shape1).elements).toContainEqual(leader)
  })

  it('leaves alone the whole of a group that holds such an element', () => {
    const doc = load()
    const grouped = { ...doc, elements: doc.elements.map((element) =>
      element.id === 'shape-2' || element.id === 'shape-7' ? { ...element, parentId: toElementId('group-9') } : element) }
    expect(canvasReadOnlyIds(grouped).has(toElementId('shape-7'))).toBe(true)
  })

  it('keeps the rest of the drawing when a shape is moved', () => {
    const base = load()
    const next = move(base, shape1)
    expectOthersKept(next, ['shape-1'])
    expect(editorElementChanges(base, next).changes).toHaveLength(1)
  })

  it('keeps the rest of the drawing when a shape is restyled, duplicated or brought to the front', () => {
    const doc = load()
    const restyled = { ...doc, elements: doc.elements.map((element) =>
      element.id === 'shape-1' ? patchEditorElement(element, { stroke: '#2563eb', strokeWidth: 3 }) : element) }
    expectOthersKept(restyled, ['shape-1'])

    const duplicated = duplicateEditorElements(doc, shape1)
    expectOthersKept(duplicated.document, [])
    // The copy stays on its layer.
    expect(duplicated.document.elements.find((element) => element.id === duplicated.selectedIds[0]))
      .toMatchObject({ layerId: 'walls', byLayer: { color: true, lineWeight: true } })

    // Reordering renumbers every element; nothing else about them changes.
    const front = editorDocumentToBackendSaveInput(reorderEditorElements(doc, shape1, 'front'))
    const given = asSaved(draftingDrawingDto())
    expect(front.blocks).toStrictEqual(given.blocks)
    expect(front.layers).toStrictEqual(given.layers)
    expect(front.elements.map((element) => ({ ...element, order: 0 })).sort((a, b) => a.id.localeCompare(b.id)))
      .toStrictEqual(given.elements.map((element) => ({ ...element, order: 0 })).sort((a, b) => a.id.localeCompare(b.id)))
  })

  it('gives a look chosen on the canvas to the element, not its layer', () => {
    const [rectangle] = load().elements
    const patched = patchEditorElement(rectangle, { stroke: '#2563eb', strokeWidth: 3 })
    expect(patched.byLayer).toEqual({})
    expect(patched).toMatchObject({ style: { stroke: '#2563eb', strokeWidth: 3 } })
    expect((patched as { style: object }).style).not.toHaveProperty('lineWeight')
    // Changing only the fill leaves the layer's colour and width in charge.
    expect(patchEditorElement(rectangle, { fill: '#000000' }).byLayer).toEqual({ color: true, lineWeight: true })
  })

  it('undoes a move without touching what was drawn in the drawing screen since', () => {
    const current = load()
    // The snapshot was taken before the drawing screen added the dimension and locked a layer.
    const snapshot = { ...current, layers: undefined, blocks: undefined, units: undefined,
      elements: current.elements.filter((element) => element.id !== 'shape-2')
        .map((element) => (element.id === 'shape-1' || element.id === 'shape-6' ? { ...element, x: -5 } : element)) }
    // What the edit left: the same drawing with the rectangle where it is now.
    const left = { ...snapshot, elements: snapshot.elements
      .map((element) => current.elements.find((one) => one.id === element.id && element.id === 'shape-1') ?? element) }
    const restored = restoreCanvasSnapshot(current, left, snapshot)
    expect(editorElementChanges(current, restored).changes).toEqual([
      expect.objectContaining({ element: expect.objectContaining({ id: 'shape-1', x: -5 }) }),
    ])
    expect(restored.layers).toBe(current.layers)
    expect(restored.blocks).toBe(current.blocks)
    expect(restored.units).toBe('mm')
  })

  it('undoes and redoes my edit only, leaving what someone else added or changed since', () => {
    const before = load()
    // My edit moves one rectangle; then someone else adds a shape and moves another.
    const after = move(before, shape1)
    const added = { ...before.elements[0], id: toElementId('shape-50'), x: 999 }
    const now = { ...after, elements: [...after.elements.map((element) =>
      (element.id === 'shape-7' ? { ...element, x: -30 } : element)), added] }
    const x = (document: EditorDocument, id: string) => document.elements.find((element) => element.id === id)?.x

    const undone = restoreCanvasSnapshot(now, after, before)
    expect([x(undone, 'shape-1'), x(undone, 'shape-7'), x(undone, 'shape-50')])
      .toEqual([x(before, 'shape-1'), -30, 999])
    const redone = restoreCanvasSnapshot(undone, before, after)
    expect([x(redone, 'shape-1'), x(redone, 'shape-7'), x(redone, 'shape-50')]).toEqual([x(after, 'shape-1'), -30, 999])
  })
})
