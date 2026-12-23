import { describe, expect, it, vi } from 'vitest'
import { anchorAt, createDimensionElement, createLineElement, createRectangleElement, toElementId, type EditorDocument } from '@dev-forge-regime/flowmat-editor'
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
    const sent: Parameters<typeof saveCanvasEdit>[4] = []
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
    const sent: Parameters<typeof saveCanvasEdit>[4] = []
    await saveCanvasEdit(remote.api, opened, at(111), opened, sent)

    const result = await saveCanvasEdit(remote.api, opened, at(222), opened, sent)

    expect(remote.element('shape-1')?.x).toBe(222)
    expect(result.overtaken).toEqual([])
  })

  const lose = async (opened: EditorDocument, to: EditorDocument, latest: Awaited<ReturnType<CanvasSaveApi['fetch']>>,
    remote: ReturnType<typeof server>) => {
    const sent: Parameters<typeof saveCanvasEdit>[4] = []
    // It reaches the server; the answer is lost, so the caller keeps `latest` and what was sent.
    await saveCanvasEdit(remote.api, opened, to, latest, sent)
    return sent
  }
  const at = (document: EditorDocument, id: string, x: number) => ({ ...document,
    elements: document.elements.map((element) => (element.id === id ? { ...element, x } : element)) })

  it('keeps their move when a merged save went unanswered', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    await saveCanvasEdit(remote.api, opened, at(opened, 'shape-1', 111), opened)
    const latest = await remote.api.fetch()
    const added = withElements(opened, shape('shape-40', 3))
    const sent = await lose(opened, added, latest, remote)

    await saveCanvasEdit(remote.api, opened, at(added, 'shape-40', 7), latest, sent)

    expect(remote.element('shape-1')?.x).toBe(111)
    expect(remote.element('shape-40')?.x).toBe(7)
  })

  it('keeps their new shape when a merged save went unanswered', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    await saveCanvasEdit(remote.api, opened, withElements(opened, shape('shape-50', 4)), opened)
    const latest = await remote.api.fetch()
    const mine = at(opened, 'shape-1', 20)
    const sent = await lose(opened, mine, latest, remote)

    await saveCanvasEdit(remote.api, opened, at(mine, 'shape-1', 30), latest, sent)

    expect(remote.element('shape-50')?.x).toBe(4)
    expect(remote.element('shape-1')?.x).toBe(30)
  })

  it('saves the undo of a move whose answer was lost', async () => {
    const remote = server()
    const opened = await remote.api.fetch()
    const before = remote.element('shape-1')?.x
    const sent = await lose(opened, at(opened, 'shape-1', 111), opened, remote)

    await saveCanvasEdit(remote.api, opened, opened, opened, sent)

    expect(remote.element('shape-1')?.x).toBe(before)
  })

  it('saves the undo of a deletion whose answer was lost', async () => {
    const remote = server()
    const first = await remote.api.fetch()
    await saveCanvasEdit(remote.api, first, withElements(first, shape('shape-20', 1)), first)
    const opened = await remote.api.fetch()
    const sent = await lose(opened, { ...opened,
      elements: opened.elements.filter((element) => element.id !== 'shape-20') }, opened, remote)
    expect(remote.element('shape-20')).toBeUndefined()

    const result = await saveCanvasEdit(remote.api, opened, opened, opened, sent)

    expect(remote.element('shape-20')?.x).toBe(1)
    expect(result.saved.elements.map((element) => element.id)).toContain('shape-20')
  })
})

describe('saving a canvas edit of a shape with a dimension on it', () => {
  async function dimensioned() {
    const remote = server()
    const first = await remote.api.fetch()
    const added = withElements(first, shape('shape-20', 0), shape('shape-21', 100))
    const anchor = (id: string, x: number) => anchorAt(added, toElementId(id), { x, y: 0 })!
    const dimension = { ...createDimensionElement({ id: toElementId('shape-22'), kind: 'linear', axis: 'horizontal',
      from: { x: 10, y: 0 }, to: { x: 100, y: 0 }, offset: -20, order: 40 }),
    anchors: { from: anchor('shape-20', 10), to: anchor('shape-21', 100) } }
    await saveCanvasEdit(remote.api, first, withElements(added, dimension), first)
    const opened = await remote.api.fetch()
    const ends = () => {
      const geometry = remote.element('shape-22')!.geometry as { from: { x: number }; to: { x: number } }
      const x = remote.element('shape-22')!.x
      return [x + geometry.from.x, x + geometry.to.x]
    }
    return { remote, opened, ends }
  }
  const to = (document: EditorDocument, id: string, x: number) => ({ ...document,
    elements: document.elements.map((element) => (element.id === id ? { ...element, x } : element)) })

  it('sends the shape and the dimension together', async () => {
    const { remote, opened, ends } = await dimensioned()
    const patch = vi.spyOn(remote.api, 'patch')

    await saveCanvasEdit(remote.api, opened, to(opened, 'shape-21', 150), opened)

    expect(ends()).toEqual([10, 150])
    expect(patch).toHaveBeenCalledTimes(1)
  })

  it('measures their shape where their move was kept over mine', async () => {
    const { remote, opened, ends } = await dimensioned()
    await saveCanvasEdit(remote.api, opened, to(opened, 'shape-21', 300), opened)

    const result = await saveCanvasEdit(remote.api, opened, to(opened, 'shape-21', 150), opened)

    expect(result.overtaken).toEqual(['shape-21'])
    expect(remote.element('shape-21')?.x).toBe(300)
    expect(ends()).toEqual([10, 300])
  })
})
