import { describe, expect, it } from 'vitest'
import { createLineElement, createRectangleElement, toElementId, type EditorDocument } from '@dev-forge-regime/flowmat-editor'
import {
  backendDtoToEditorDocument,
  editorDocumentToBackendSaveInput,
  editorElementChanges,
  type BackendEditorDocumentDto,
} from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import { draftingDrawingDto } from '../../../entities/editor-document/model/draftingDrawing.fixture'
import { saveCanvasEdit, type CanvasSaveApi } from './canvasSave'
import { duplicateEditorElements } from './workspaceEditorDocument'

/** A server holding one drawing, answering element changes as the API does (versions, 409). */
function server() {
  let dto: BackendEditorDocumentDto = draftingDrawingDto()
  const api: CanvasSaveApi = {
    fetch: async () => backendDtoToEditorDocument(structuredClone(dto)),
    patch: async (base, document) => {
      const { changes, nextElementSeq } = editorElementChanges(base, document)
      for (const change of changes) {
        const id = 'deleteId' in change ? change.deleteId : change.element.id
        const now = dto.elements.find((element) => element.id === id)
        if ('deleteId' in change ? now && now.version !== change.baseVersion : now?.version !== change.baseVersion) {
          throw Object.assign(new Error(`${id} was changed by someone else.`), { httpStatus: 409 })
        }
      }
      for (const change of changes) {
        const id = 'deleteId' in change ? change.deleteId : change.element.id
        const version = dto.elements.find((element) => element.id === id)?.version ?? 0
        dto.elements = dto.elements.filter((element) => element.id !== id)
        if ('element' in change) dto.elements.push({ ...structuredClone(change.element), version: version + 1, versionNonce: 1 })
      }
      dto = { ...dto, version: dto.version + 1, nextElementSeq }
      return backendDtoToEditorDocument(structuredClone(dto))
    },
  }
  return { api, element: (id: string) => dto.elements.find((element) => element.id === id), ids: () => dto.elements.map((e) => e.id) }
}

const shape = (id: string, x: number) =>
  createRectangleElement({ id: toElementId(id), x, y: 0, width: 10, height: 10, order: 30 })
const withElements = (document: EditorDocument, ...added: EditorDocument['elements']) =>
  ({ ...document, elements: [...document.elements, ...added] })

describe('saving a canvas edit', () => {
  it('keeps the new shapes of both when two canvases gave them the same id', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    // Both duplicate from the drawing as they opened it.
    const theirs = duplicateEditorElements(opened, [toElementId('shape-1')])
    await saveCanvasEdit(remote.api, opened, theirs.document, opened)
    const mine = duplicateEditorElements(opened, [toElementId('shape-7')])

    const result = await saveCanvasEdit(remote.api, opened, mine.document, opened)

    const copy = theirs.selectedIds[0]
    expect(mine.selectedIds[0]).toBe(copy)
    const renamed = result.renames.elements.get(copy)!
    expect(remote.element(copy)?.geometry).toEqual(remote.element('shape-1')?.geometry)
    expect(remote.element(renamed)?.geometry).toEqual(remote.element('shape-7')?.geometry)
    expect(result.notice).toBeNull()
    // The drawing screen's content is as it was.
    expect(remote.ids()).toContain('insert-4')
  })

  it('binds my new connector to the shape under its new id', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    await saveCanvasEdit(remote.api, opened, withElements(opened, shape('shape-20', 1)), opened)
    const line = createLineElement({ id: toElementId('shape-21'), start: { x: 0, y: 0 }, end: { x: 9, y: 9 }, order: 31,
      startBinding: { elementId: toElementId('shape-20'), anchor: 'left' } })

    const result = await saveCanvasEdit(remote.api, opened, withElements(opened, shape('shape-20', 2), line), opened)

    const renamed = result.renames.elements.get('shape-20')!
    expect(remote.element(renamed)?.x).toBe(2)
    expect(remote.element('shape-21')?.geometry).toMatchObject({ startBinding: { elementId: renamed } })
  })

  it('does not delete what an earlier answer brought that the edit never saw', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    await saveCanvasEdit(remote.api, opened, withElements(opened, shape('shape-20', 1)), opened)
    // My edit was made on the drawing without their shape; the latest server document has it.
    const latest = await remote.api.fetch()

    await saveCanvasEdit(remote.api, opened, withElements(opened, shape('shape-30', 2)), latest)

    expect(remote.ids()).toEqual(expect.arrayContaining(['shape-20', 'shape-30']))
  })

  it('keeps theirs where both changed one shape, says so, and still saves my new one', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    const move = (document: EditorDocument, x: number) => ({ ...document,
      elements: document.elements.map((element) => (element.id === 'shape-1' ? { ...element, x } : element)) })
    await saveCanvasEdit(remote.api, opened, move(opened, 111), opened)

    const result = await saveCanvasEdit(remote.api, opened, withElements(move(opened, 222), shape('shape-40', 3)), opened)

    expect(remote.element('shape-1')?.x).toBe(111)
    expect(remote.element('shape-40')?.x).toBe(3)
    expect(result.overtaken).toEqual(['shape-1'])
    expect(result.notice).toBe('shape-1 was changed by someone else. Their version is shown.')
    expect(editorDocumentToBackendSaveInput(result.saved).blocks).toHaveLength(1)
  })

  it('takes a new shape whose save went unanswered for mine, and moves that one', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    const added = withElements(opened, shape('shape-20', 1))
    const sent: EditorDocument[] = []
    // It reaches the server; the answer is lost.
    await saveCanvasEdit(remote.api, opened, added, opened, sent)
    const moved = { ...added, elements: added.elements.map((element) => (element.id === 'shape-20' ? { ...element, x: 5 } : element)) }

    const result = await saveCanvasEdit(remote.api, opened, moved, opened, sent)

    expect(remote.ids().filter((id) => /^shape-(20|21)$/.test(id))).toEqual(['shape-20'])
    expect(remote.element('shape-20')?.x).toBe(5)
    expect(result.renames.elements.size).toBe(0)
    expect(result.notice).toBeNull()
  })

  it('does not take my own unanswered move for someone else\'s', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    const at = (x: number) => ({ ...opened,
      elements: opened.elements.map((element) => (element.id === 'shape-1' ? { ...element, x } : element)) })
    const sent: EditorDocument[] = []
    await saveCanvasEdit(remote.api, opened, at(111), opened, sent)

    const result = await saveCanvasEdit(remote.api, opened, at(222), opened, sent)

    expect(remote.element('shape-1')?.x).toBe(222)
    expect(result.overtaken).toEqual([])
  })
})
