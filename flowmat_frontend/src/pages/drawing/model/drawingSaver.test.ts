import { describe, expect, it, vi } from 'vitest'
import {
  createLeaderElement,
  createDimensionElement,
  createLineElement,
  createRectangleElement,
  removeDimensionStyle,
  saveDimensionStyle,
  applyDimensionStyle,
  toElementId,
  type EditorDocument,
  type EditorElement,
} from '@dev-forge-regime/flowmat-editor'
import {
  backendDtoToEditorDocument,
  editorDocumentToBackendSaveInput,
  editorElementChanges,
  type BackendEditorDocumentDto,
} from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import { draftingDrawingDto } from '../../../entities/editor-document/model/draftingDrawing.fixture'
import { MAX_BLOCK_BYTES, MAX_CARRIED_BYTES, MAX_DRAWING_BYTES, mergeDrawings, overSaveLimit } from '../../../entities/editor-document/model/drawingMerge'
import { DrawingSaver, type DrawingApi } from './drawingSaver'

/** A server holding one drawing, answering as the API does (versions, 409). */
function server(initial: BackendEditorDocumentDto = draftingDrawingDto()) {
  let dto = structuredClone(initial)
  const calls: string[] = []
  const conflict = () => Object.assign(new Error('changed by someone else'), { httpStatus: 409 })
  const api: DrawingApi = {
    fetch: async () => backendDtoToEditorDocument(structuredClone(dto)),
    put: async (document) => {
      calls.push('put')
      const input = editorDocumentToBackendSaveInput(document)
      if (input.expectedVersion !== dto.version) throw conflict()
      const { expectedVersion: _expected, elements, ...rest } = input
      dto = { ...structuredClone(rest), version: dto.version + 1, versionNonce: 1,
        elements: structuredClone(elements).map((element) => ({ ...element,
          version: (dto.elements.find((one) => one.id === element.id)?.version ?? 0) + 1, versionNonce: 1 })) }
      return backendDtoToEditorDocument(structuredClone(dto))
    },
    patch: async (base, document) => {
      calls.push('patch')
      const { changes } = editorElementChanges(base, document)
      for (const change of changes) {
        const id = 'deleteId' in change ? change.deleteId : change.element.id
        const now = dto.elements.find((element) => element.id === id)
        if ('deleteId' in change ? now && now.version !== change.baseVersion : now?.version !== change.baseVersion) {
          throw conflict()
        }
      }
      for (const change of changes) {
        const id = 'deleteId' in change ? change.deleteId : change.element.id
        const version = dto.elements.find((element) => element.id === id)?.version ?? 0
        dto.elements = dto.elements.filter((element) => element.id !== id)
        if ('element' in change) dto.elements.push({ ...structuredClone(change.element), version: version + 1, versionNonce: 1 })
      }
      dto.version += 1
      return backendDtoToEditorDocument(structuredClone(dto))
    },
  }
  return {
    api,
    calls,
    now: () => dto,
    element: (id: string) => dto.elements.find((element) => element.id === id),
    /** Someone else's save. */
    change(update: (dto: BackendEditorDocumentDto) => void) {
      update(dto)
      dto.version += 1
    },
    moveElsewhere(id: string, x: number) {
      this.change((current) => {
        current.elements = current.elements.map((element) =>
          element.id === id ? { ...element, x, version: element.version + 1 } : element)
      })
    },
  }
}

async function start(remote = server()) {
  const saver = new DrawingSaver(remote.api, await remote.api.fetch())
  return { remote, saver }
}

const moved = (document: EditorDocument, id: string, x: number): EditorDocument => ({ ...document,
  elements: document.elements.map((element) => (element.id === id ? { ...element, x } as EditorElement : element)) })
const added = (document: EditorDocument, id: string): EditorDocument => ({ ...document,
  elements: [...document.elements, createRectangleElement({ id: toElementId(id), x: 1, y: 2, width: 3, height: 4, order: 50 })] })

describe('saving the drawing', () => {
  it('sends element changes on their own, and the drawing\'s settings as a full save', async () => {
    const { remote, saver } = await start()
    await saver.edit(moved(saver.snapshot().document, 'shape-1', 500))
    await saver.edit({ ...saver.snapshot().document, drawingScale: 50 })
    expect(remote.calls).toEqual(['patch', 'put'])
    expect(remote.now().drawingScale).toBe(50)
    expect(remote.element('shape-1')?.x).toBe(500)
    expect(saver.snapshot()).toMatchObject({ status: 'saved', merged: 0 })
  })

  it('leaves the document on screen as it is after a save, so undo keeps its history', async () => {
    const { saver } = await start()
    const next = moved(saver.snapshot().document, 'shape-1', 500)
    await saver.edit(next)
    expect(saver.snapshot().document).toBe(next)
  })

  it('saves edits made while a save is on its way, after it', async () => {
    const { remote, saver } = await start()
    const first = saver.edit(moved(saver.snapshot().document, 'shape-1', 500))
    const second = saver.edit(moved(saver.snapshot().document, 'shape-7', 600))
    await Promise.all([first, second])
    expect(remote.calls).toEqual(['patch', 'patch'])
    expect(remote.element('shape-7')?.x).toBe(600)
  })

  it('brings in what someone else added or moved, and never deletes it with a later save', async () => {
    const { remote, saver } = await start()
    remote.moveElsewhere('shape-7', 77)
    remote.change((dto) => dto.elements.push({ ...dto.elements[0], id: 'shape-9', version: 1 }))

    await saver.edit(moved(saver.snapshot().document, 'shape-1', 500))
    expect(saver.snapshot().merged).toBe(1)
    expect(saver.snapshot().document.elements.map((element) => String(element.id))).toContain('shape-9')

    await saver.edit({ ...saver.snapshot().document, drawingScale: 20 })
    expect(remote.element('shape-9')).toBeDefined()
    expect(remote.element('shape-7')?.x).toBe(77)
  })

  it('merges a full save refused because another element changed, and saves again', async () => {
    const { remote, saver } = await start()
    remote.moveElsewhere('shape-7', 77)
    await saver.edit({ ...saver.snapshot().document, drawingScale: 20 })
    expect(remote.calls).toEqual(['put', 'put'])
    expect(remote.now().drawingScale).toBe(20)
    expect(remote.element('shape-7')?.x).toBe(77)
    expect(saver.snapshot().status).toBe('saved')
  })

  it('keeps the drawing on screen when both changed the same element, until the person chooses', async () => {
    const { remote, saver } = await start()
    remote.moveElsewhere('shape-1', 11)
    await saver.edit(moved(saver.snapshot().document, 'shape-1', 500))
    expect(saver.snapshot()).toMatchObject({ status: 'conflict', conflicts: ['shape-1'] })
    // Further edits are kept, and nothing is sent.
    await saver.edit(moved(saver.snapshot().document, 'shape-7', 600))
    expect(remote.calls).toEqual(['patch'])
    expect(saver.snapshot().document.elements.find((element) => element.id === 'shape-1')?.x).toBe(500)

    await saver.overwrite()
    expect(remote.element('shape-1')?.x).toBe(500)
    expect(remote.element('shape-7')?.x).toBe(600)
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
  })

  it('shows the server\'s drawing when the person gives theirs up', async () => {
    const { remote, saver } = await start()
    remote.moveElsewhere('shape-1', 11)
    await saver.edit(moved(saver.snapshot().document, 'shape-1', 500))
    await saver.reload()
    expect(saver.snapshot().status).toBe('saved')
    expect(saver.snapshot().document.elements.find((element) => element.id === 'shape-1')?.x).toBe(11)
  })

  it('keeps an edit whose save failed, and saves it when asked again', async () => {
    const { remote, saver } = await start()
    const patch = vi.spyOn(remote.api, 'patch').mockRejectedValueOnce(Object.assign(new Error('Server error'), { httpStatus: 500 }))
    await saver.edit(added(saver.snapshot().document, 'shape-30'))
    expect(saver.snapshot()).toMatchObject({ status: 'failed', failure: 'Server error' })
    await saver.save()
    expect(patch).toHaveBeenCalledTimes(2)
    expect(remote.element('shape-30')).toBeDefined()
    expect(saver.snapshot().status).toBe('saved')
  })

  it('does not send blocks over the server\'s 2 MiB limit', async () => {
    const { remote, saver } = await start()
    const document = saver.snapshot().document
    const block = document.blocks![0]
    await saver.edit({ ...document, blocks: [{ ...block, name: 'x'.repeat(MAX_BLOCK_BYTES) }] })
    expect(remote.calls).toEqual([])
    expect(saver.snapshot()).toMatchObject({ status: 'failed', failure: 'blocks-too-large' })
  })
})

describe('a new drawing, shown in millimetres before anything is stored', () => {
  const empty = () => server({ ...draftingDrawingDto(), elements: [], units: undefined, drawingScale: undefined,
    layers: undefined, blocks: undefined })
  async function open(remote: ReturnType<typeof server>, readOnly = false) {
    const loaded = await remote.api.fetch()
    return new DrawingSaver(remote.api, loaded, { ...loaded, units: 'mm' }, readOnly)
  }
  const firstShape = (units: 'mm' | 'cm') => (dto: BackendEditorDocumentDto) => {
    dto.units = units
    dto.elements.push({ ...draftingDrawingDto().elements[0], id: 'shape-9', version: 1 })
  }

  it('takes the unit someone else saved while it was only looked at, and sends nothing', async () => {
    for (const readOnly of [false, true]) {
      const remote = empty()
      const saver = await open(remote, readOnly)
      remote.change(firstShape('cm'))
      await saver.refresh()
      expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [], unitsTaken: 'cm' })
      expect(saver.snapshot().document.units).toBe('cm')
      expect(saver.snapshot().document.elements).toHaveLength(1)
      expect(remote.calls).toEqual([])
    }
  })

  it('takes their unit when its own first save is refused, and keeps both shapes', async () => {
    const remote = empty()
    const saver = await open(remote)
    remote.change(firstShape('cm'))
    await saver.edit(added(saver.snapshot().document, 'shape-30'))
    expect(saver.snapshot()).toMatchObject({ status: 'saved', unitsTaken: 'cm' })
    expect(remote.now().units).toBe('cm')
    expect(remote.now().elements.map((element) => element.id).sort()).toEqual(['shape-30', 'shape-9'])
  })

  it('keeps millimetres while others save no unit and no shape, and stores them with the first shape', async () => {
    const remote = empty()
    const saver = await open(remote)
    remote.change((dto) => { dto.drawingScale = 50 })
    await saver.refresh()
    expect(saver.snapshot().document).toMatchObject({ units: 'mm', drawingScale: 50 })
    await saver.edit(added(saver.snapshot().document, 'shape-30'))
    expect(remote.now().units).toBe('mm')
    expect(saver.snapshot().unitsTaken).toBeNull()
  })

  it('still stops when a unit the person chose differs from theirs', async () => {
    const remote = empty()
    const saver = await open(remote)
    remote.change(firstShape('cm'))
    await saver.edit({ ...saver.snapshot().document, units: 'm' })
    expect(saver.snapshot()).toMatchObject({ status: 'conflict', conflicts: ['units'] })
  })
})

it('never sends what someone who may only read changed in their view, and shows theirs over it', async () => {
  const remote = server()
  const loaded = await remote.api.fetch()
  const saver = new DrawingSaver(remote.api, loaded, loaded, true)
  const [layer] = saver.snapshot().document.layers!
  await saver.edit({ ...saver.snapshot().document,
    layers: saver.snapshot().document.layers!.map((one) => (one.id === layer.id ? { ...one, visible: false } : one)) })
  remote.change((dto) => { dto.layers = dto.layers!.map((one) => (one.id === layer.id ? { ...one, name: 'Theirs' } : one)) })
  await saver.refresh()
  expect(remote.calls).toEqual([])
  expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
  expect(saver.snapshot().document.layers![0].name).toBe('Theirs')
})

describe('dimension styles', () => {
  const style = (name: string, textHeight = 3, id = 'dimstyle-1') => ({ id, name, textHeight })
  const withStyle = (document: EditorDocument, ...args: Parameters<typeof style>) =>
    saveDimensionStyle(document, style(...args)).document
  const dimensioned = () => {
    const dto = draftingDrawingDto()
    const dimension = createDimensionElement({ id: toElementId('dim-1'), kind: 'aligned', from: { x: 0, y: 0 },
      to: { x: 100, y: 0 }, offset: 20, order: 60 })
    const input = editorDocumentToBackendSaveInput({ ...backendDtoToEditorDocument(dto), elements: [dimension] }).elements[0]
    return server({ ...dto, elements: [...dto.elements, { ...input, version: 1, versionNonce: 1 }] })
  }
  const names = (dto: BackendEditorDocumentDto) => dto.dimensionStyles?.map((one) => one.name).sort()
  const dimension = (document: EditorDocument) =>
    document.elements.find((element) => element.id === 'dim-1') as Extract<EditorElement, { type: 'dimension' }>

  it('saves a style on its own as a full save, and reads it again when changed', async () => {
    const { remote, saver } = await start(dimensioned())
    await saver.edit(withStyle(saver.snapshot().document, 'Plan'))
    expect(remote.calls).toEqual(['put'])
    expect(names(remote.now())).toEqual(['Plan'])
    await saver.edit(withStyle(saver.snapshot().document, 'Plan', 5))
    expect((await remote.api.fetch()).dimensionStyles).toEqual([style('Plan', 5)])
  })

  it('keeps both styles two people added at once, and a dimension keeps the one it was put in', async () => {
    const { remote, saver } = await start(dimensioned())
    remote.change((dto) => { dto.dimensionStyles = [style('Theirs', 7)] })
    const mine = withStyle(saver.snapshot().document, 'Mine')
    await saver.edit(applyDimensionStyle(mine, [toElementId('dim-1')], 'dimstyle-1'))
    expect(saver.snapshot().status).toBe('saved')
    expect(names(remote.now())).toEqual(['Mine', 'Theirs'])
    const kept = remote.now().dimensionStyles!.find((one) => one.name === 'Mine')!
    expect(kept.id).not.toBe('dimstyle-1')
    expect(dimension(saver.snapshot().document).styleId).toBe(kept.id)
    expect((await remote.api.fetch()).elements.find((element) => element.id === 'dim-1')).toMatchObject({ styleId: kept.id })
  })

  it('stops when two people changed the same style differently', async () => {
    const { remote, saver } = await start(dimensioned())
    await saver.edit(withStyle(saver.snapshot().document, 'Plan'))
    remote.change((dto) => { dto.dimensionStyles = [style('Plan', 7)] })
    await saver.edit(withStyle(saver.snapshot().document, 'Plan', 5))
    expect(saver.snapshot()).toMatchObject({ status: 'conflict', conflicts: ['dimensionStyles'] })
    expect(remote.now().dimensionStyles).toEqual([style('Plan', 7)])
  })

  it('lets one person use a style another deleted: the dimension keeps its look and the style stays gone', async () => {
    const { remote, saver } = await start(dimensioned())
    await saver.edit(withStyle(saver.snapshot().document, 'Plan', 9))
    remote.change((dto) => { dto.dimensionStyles = removeDimensionStyle(
      backendDtoToEditorDocument(dto), 'dimstyle-1').dimensionStyles!.slice() })
    await saver.edit(applyDimensionStyle(saver.snapshot().document, [toElementId('dim-1')], 'dimstyle-1'))
    expect(saver.snapshot().status).toBe('saved')
    expect(remote.now().dimensionStyles ?? []).toEqual([])
    expect(dimension(saver.snapshot().document).styleId).toBe('dimstyle-1')
  })
})

it('counts dimension styles with the layers toward the limit of what the server does not know', async () => {
  const { remote, saver } = await start()
  await saver.edit({ ...saver.snapshot().document,
    dimensionStyles: [{ id: 'dimstyle-1', name: 'x'.repeat(MAX_CARRIED_BYTES), textHeight: 3 }] })
  expect(remote.calls).toEqual([])
  expect(saver.snapshot()).toMatchObject({ status: 'failed', failure: 'layers-too-large' })
})

describe('layouts, which this screen does not show yet', () => {
  const sheet = (id: string, name: string, elements: unknown[] = []) => ({ id, name, paper: 'A3' as const, landscape: true,
    viewports: [{ id: 'v1', x: 10, y: 10, width: 200, height: 150, center: { x: 0, y: 0 }, scale: 50 }], elements })
  const withSheets = (layouts: unknown[] | undefined) => server({ ...draftingDrawingDto(),
    ...(layouts === undefined ? null : { layouts: layouts as BackendEditorDocumentDto['layouts'] }) })
  const onSheet = (id: string) => ({ ...draftingDrawingDto().elements[0], id })

  it('sends none when the drawing has none: neither left out ones nor an empty list appear', async () => {
    const { remote, saver } = await start(withSheets(undefined))
    const put = vi.spyOn(remote.api, 'put')
    await saver.edit({ ...saver.snapshot().document, drawingScale: 50 })
    expect(editorDocumentToBackendSaveInput(put.mock.calls[0][0])).not.toHaveProperty('layouts')
  })

  it('sends stored layouts back as they were with a full save, their elements included', async () => {
    const stored = [sheet('layout-1', 'Plan', [onSheet('shape-90')])]
    const { remote, saver } = await start(withSheets(stored))
    await saver.edit({ ...saver.snapshot().document, drawingScale: 50 })
    expect(remote.calls).toEqual(['put'])
    expect(remote.now().layouts).toMatchObject([{ id: 'layout-1', name: 'Plan', viewports: stored[0].viewports,
      elements: [{ id: 'shape-90', geometry: stored[0].elements[0] && (stored[0].elements[0] as { geometry: object }).geometry }] }])
    await saver.edit(moved(saver.snapshot().document, 'shape-1', 500))
    expect(remote.calls).toEqual(['put', 'patch'])
    expect(remote.now().layouts).toHaveLength(1)
  })

  it('keeps an empty list an empty list', async () => {
    const { remote, saver } = await start(withSheets([]))
    await saver.edit({ ...saver.snapshot().document, drawingScale: 50 })
    expect(remote.now().layouts).toEqual([])
  })

  it('merges layouts by id, and says there are none when both removed what was left', async () => {
    const two = [sheet('layout-1', 'Plan'), sheet('layout-2', 'Detail')]
    const { remote, saver } = await start(withSheets(two))
    remote.change((dto) => { dto.layouts = [dto.layouts![0]] })
    const document = saver.snapshot().document
    await saver.edit({ ...document, layouts: document.layouts!.slice(1) })
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
    expect(remote.now().layouts).toEqual([])
  })

  const drawnOn = (document: EditorDocument, update: (layout: NonNullable<EditorDocument['layouts']>[number]) => object) =>
    ({ ...document, layouts: document.layouts!.map((layout, index) => (index ? layout : { ...layout, ...update(layout) })) })
  const onPaper = (id: string, x = 10) => createRectangleElement({ id: toElementId(id), x, y: 10, width: 20, height: 10,
    order: 1 })
  const stored = (dto: BackendEditorDocumentDto) => dto.layouts![0]
  async function together(theirs: (layout: ReturnType<typeof stored>) => void, mine: Parameters<typeof drawnOn>[1]) {
    const { remote, saver } = await start(withSheets([sheet('layout-1', 'Plan', [onSheet('shape-90')])]))
    remote.change((dto) => theirs(stored(dto)))
    await saver.edit(drawnOn(saver.snapshot().document, mine))
    return { remote, saver }
  }
  const theirShape = (layout: ReturnType<typeof stored>) => { layout.elements = [...layout.elements,
    { ...onSheet('shape-91'), order: 2 } as never] }
  const moveShape = (x: number) => (layout: ReturnType<typeof stored>) => { layout.elements = layout.elements.map((element) =>
    ({ ...element, x, version: 1 })) }

  it('keeps what two people put on one sheet, and the name one of them gave it', async () => {
    const { remote, saver } = await together((layout) => { theirShape(layout); layout.name = 'Theirs' },
      (layout) => ({ elements: [...layout.elements, onPaper('shape-92')] }))
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
    expect(stored(remote.now()).name).toBe('Theirs')
    expect(stored(remote.now()).elements.map((element) => element.id).sort()).toEqual(['shape-90', 'shape-91', 'shape-92'])
    expect(saver.snapshot().document.layouts![0].elements).toHaveLength(3)
  })

  it('keeps a viewport one person moved while the other drew', async () => {
    const { remote, saver } = await together((layout) => { layout.viewports = [{ ...layout.viewports[0], x: 77 }] },
      (layout) => ({ elements: [...layout.elements, onPaper('shape-92')] }))
    expect(saver.snapshot().status).toBe('saved')
    expect(stored(remote.now()).viewports[0].x).toBe(77)
    expect(stored(remote.now()).elements).toHaveLength(2)
  })

  it('stops when both changed the same shape of a sheet, or its name', async () => {
    const shape = await together(moveShape(33),
      (layout) => ({ elements: layout.elements.map((element) => ({ ...element, x: 44 })) }))
    expect(shape.saver.snapshot()).toMatchObject({ status: 'conflict', conflicts: ['layouts'] })
    const name = await together((layout) => { layout.name = 'Theirs' }, () => ({ name: 'Mine' }))
    expect(name.saver.snapshot()).toMatchObject({ status: 'conflict', conflicts: ['layouts'] })
    expect(stored(name.remote.now()).name).toBe('Theirs')
  })

  const ids = (dto: BackendEditorDocumentDto) => [...dto.elements, ...dto.layouts!.flatMap((layout) => layout.elements)]
    .map((element) => element.id)

  it('keeps both new shapes two people gave one number on one sheet', async () => {
    const { remote, saver } = await together(theirShape, (layout) => ({ elements: [...layout.elements, onPaper('shape-91')] }))
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
    expect(stored(remote.now()).elements).toHaveLength(3)
    expect(new Set(ids(remote.now())).size).toBe(ids(remote.now()).length)
  })

  it('gives my new shape of a sheet another number when the model took its', async () => {
    const { remote, saver } = await start(withSheets([sheet('layout-1', 'Plan', [onSheet('shape-90')])]))
    remote.change((dto) => dto.elements.push({ ...dto.elements[0], id: 'shape-91', version: 1 }))
    const line = createLineElement({ id: toElementId('shape-92'), start: { x: 0, y: 0 }, end: { x: 5, y: 0 }, order: 3 })
    await saver.edit(drawnOn(saver.snapshot().document,
      (layout) => ({ elements: [...layout.elements, onPaper('shape-91'), line] })))
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
    expect(stored(remote.now()).elements).toHaveLength(3)
    expect(stored(remote.now()).elements.map((element) => element.id)).not.toContain('shape-91')
    expect(new Set(ids(remote.now())).size).toBe(ids(remote.now()).length)
  })

  it('numbers apart what two people drew on two sheets under one number', async () => {
    const { remote, saver } = await start(withSheets([sheet('layout-1', 'Plan'), sheet('layout-2', 'Detail')]))
    remote.change((dto) => { dto.layouts![1].elements = [{ ...onSheet('shape-91') } as never] })
    await saver.edit(drawnOn(saver.snapshot().document, () => ({ elements: [onPaper('shape-91')] })))
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
    const [first, second] = remote.now().layouts!
    expect(second.elements[0].id).toBe('shape-91')
    expect(first.elements[0].id).not.toBe('shape-91')
  })

  it('keeps both viewports two people put on one sheet under one number', async () => {
    const port = (x: number) => ({ id: 'viewport-2', x, y: 0, width: 50, height: 50, center: { x: 0, y: 0 }, scale: 10 })
    const { remote, saver } = await together((layout) => { layout.viewports = [...layout.viewports, port(100)] },
      (layout) => ({ viewports: [...layout.viewports, port(200)] }))
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
    expect(stored(remote.now()).viewports.map((viewport) => [viewport.id, viewport.x]))
      .toEqual([['v1', 10], ['viewport-2', 100], ['viewport-3', 200]])
  })

  it('numbers my sheet when someone else made one of the same name', async () => {
    const { remote, saver } = await start(withSheets([]))
    remote.change((dto) => { dto.layouts = [sheet('layout-a', 'Layout1')] as never })
    await saver.edit({ ...saver.snapshot().document,
      layouts: [sheet('layout-b', 'layout1') as never] })
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
    expect(remote.now().layouts!.map((layout) => layout.name)).toEqual(['Layout1', 'layout1 2'])
  })

  it('stops when one removed a sheet the other drew on', async () => {
    const { remote, saver } = await start(withSheets([sheet('layout-1', 'Plan')]))
    remote.change((dto) => { dto.layouts = [] })
    await saver.edit(drawnOn(saver.snapshot().document, () => ({ elements: [onPaper('shape-92')] })))
    expect(saver.snapshot()).toMatchObject({ status: 'conflict', conflicts: ['layouts'] })
  })

  it('takes a shape moved again after a save whose answer was lost for mine alone', async () => {
    const { remote, saver } = await start(withSheets([sheet('layout-1', 'Plan', [onSheet('shape-90')])]))
    const put = remote.api.put
    vi.spyOn(remote.api, 'put').mockImplementationOnce(async (document) => {
      await put(document)
      throw new Error('The answer was lost')
    })
    const move = (x: number) => drawnOn(saver.snapshot().document,
      (layout) => ({ elements: layout.elements.map((element) => ({ ...element, x })) }))
    await saver.edit(move(44))
    expect(saver.snapshot().status).toBe('failed')
    await saver.edit(move(55))
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
    expect(stored(remote.now()).elements[0].x).toBe(55)
  })

  it('gives a new shape another id when a layout saved meanwhile uses it', async () => {
    const { remote, saver } = await start(withSheets(undefined))
    remote.change((dto) => { dto.layouts = [sheet('layout-1', 'Plan', [onSheet('shape-30')])] as never })
    await saver.edit({ ...added(saver.snapshot().document, 'shape-30'), drawingScale: 50 })
    expect(saver.snapshot().status).toBe('saved')
    expect(remote.element('shape-30')).toBeUndefined()
    expect(remote.now().layouts![0].elements[0].id).toBe('shape-30')
    expect(remote.now().elements.length).toBe(draftingDrawingDto().elements.length + 1)
  })
})

it('counts fields the server does not know against their own limit, but not layer ids and by-layer marks', async () => {
  const { remote, saver } = await start()
  const document = saver.snapshot().document
  const layerId = 'l'.repeat(MAX_CARRIED_BYTES)
  expect(overSaveLimit({ ...document, elements: [{ ...document.elements[0], layerId }] })).toBeNull()
  await saver.edit({ ...document, extra: { note: 'x'.repeat(MAX_CARRIED_BYTES) } })
  expect(remote.calls).toEqual([])
  expect(saver.snapshot()).toMatchObject({ status: 'failed', failure: 'layers-too-large' })
})

it('does not send a drawing over the server\'s 16 MiB limit', async () => {
  const { remote, saver } = await start()
  const document = saver.snapshot().document
  const [first] = document.elements
  const layerId = 'l'.repeat(MAX_DRAWING_BYTES / 4)
  const many = Array.from({ length: 4 }, (_, index) => ({ ...first, id: toElementId(`shape-${100 + index}`), order: 100 + index, layerId }))
  await saver.edit({ ...document, elements: [...document.elements, ...many] })
  expect(remote.calls).toEqual([])
  expect(saver.snapshot()).toMatchObject({ status: 'failed', failure: 'drawing-too-large' })
})

describe('two people drawing at once', () => {
  const shapeAt = (x: number, order: number) => (id: string) =>
    createRectangleElement({ id: toElementId(id), x, y: 2, width: 3, height: 4, order })

  it('keeps both new shapes that were given the same id, and what refers to mine follows it', async () => {
    const { remote, saver } = await start()
    const document = saver.snapshot().document
    const theirs = shapeAt(700, 40)('shape-20')
    remote.change((dto) => dto.elements.push(...editorDocumentToBackendSaveInput({ ...document, elements: [theirs] })
      .elements.map((element) => ({ ...element, version: 1, versionNonce: 1 }))))
    const mine = shapeAt(900, 41)('shape-20')
    const line = createLineElement({ id: toElementId('shape-21'), start: { x: 0, y: 0 }, end: { x: 9, y: 9 }, order: 42,
      startBinding: { elementId: toElementId('shape-20'), anchor: 'left' } })

    await saver.edit({ ...document, nextElementSeq: 22, elements: [...document.elements, mine, line] })

    expect(saver.snapshot().status).toBe('saved')
    expect(remote.element('shape-20')?.x).toBe(700)
    expect(remote.element('shape-22')?.x).toBe(900)
    expect(remote.element('shape-21')?.geometry).toMatchObject({ startBinding: { elementId: 'shape-22' } })
    expect(saver.snapshot().document.nextElementSeq).toBe(23)
  })

  it('keeps both new layers and blocks that were given the same id', async () => {
    const { remote, saver } = await start()
    const document = saver.snapshot().document
    const layer = (name: string) => ({ id: 'layer-1', name, visible: true, locked: false })
    remote.change((dto) => { dto.layers = [...dto.layers!, layer('theirs')] })
    const shape = { ...shapeAt(900, 41)('shape-30'), layerId: 'layer-1' }

    await saver.edit({ ...document, layers: [...document.layers!, layer('mine')], elements: [...document.elements, shape] })

    expect(saver.snapshot().status).toBe('saved')
    expect(remote.now().layers?.map((one) => `${one.id} ${one.name}`).slice(-2)).toEqual(['layer-1 theirs', 'layer-2 mine'])
    expect(remote.element('shape-30')?.layerId).toBe('layer-2')
  })

  it('hands the merged drawing to the editor before showing it, keeping my own elements as they were', async () => {
    const { remote, saver } = await start()
    const merged: EditorDocument[] = []
    saver.onMerge = (document) => merged.push(document)
    remote.moveElsewhere('shape-7', 77)
    const next = moved(saver.snapshot().document, 'shape-1', 500)

    await saver.edit(next)

    expect(merged).toEqual([saver.snapshot().document])
    const kept = (document: EditorDocument) => document.elements.find((element) => element.id === 'shape-1')
    expect(kept(saver.snapshot().document)).toBe(kept(next))
  })
})

it('takes what reached the server without an answer for its own, and makes no second copy', async () => {
  const { remote, saver } = await start()
  const patch = remote.api.patch.bind(remote.api)
  // The first save is stored, and its answer lost.
  vi.spyOn(remote.api, 'patch').mockImplementationOnce(async (base, document) => {
    await patch(base, document)
    throw new Error('The connection was lost.')
  })
  await saver.edit(added(saver.snapshot().document, 'shape-30'))
  expect(saver.snapshot().status).toBe('failed')

  await saver.edit(moved(saver.snapshot().document, 'shape-30', 500))

  expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
  expect(remote.now().elements.filter((element) => element.type === 'rectangle' && element.x === 500)).toHaveLength(1)
  expect(saver.snapshot().document.elements.filter((element) => element.width === 3)).toHaveLength(1)
})

it('saves a change of settings again after its answer was lost', async () => {
  const { remote, saver } = await start()
  const put = remote.api.put.bind(remote.api)
  vi.spyOn(remote.api, 'put').mockImplementationOnce(async (document) => {
    await put(document)
    throw new Error('The connection was lost.')
  })
  await saver.edit({ ...saver.snapshot().document, drawingScale: 20 })
  await saver.edit({ ...saver.snapshot().document, drawingScale: 30 })
  expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
  expect(remote.now().drawingScale).toBe(30)
})

/** The next element changes reach the server, and their answer is lost. */
function loseNextAnswer(remote: ReturnType<typeof server>) {
  const patch = remote.api.patch.bind(remote.api)
  vi.spyOn(remote.api, 'patch').mockImplementationOnce(async (base, document) => {
    await patch(base, document)
    throw new Error('The connection was lost.')
  })
}

it('saves the undo of a move whose answer was lost', async () => {
  const { remote, saver } = await start()
  const opened = saver.snapshot().document
  const before = remote.element('shape-1')?.x
  loseNextAnswer(remote)
  await saver.edit(moved(opened, 'shape-1', 500))

  await saver.edit(opened)

  expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
  expect(remote.element('shape-1')?.x).toBe(before)
})

it('saves the undo of a deletion whose answer was lost', async () => {
  const { remote, saver } = await start()
  await saver.edit(added(saver.snapshot().document, 'shape-30'))
  const opened = saver.snapshot().document
  loseNextAnswer(remote)
  await saver.edit({ ...opened, elements: opened.elements.filter((element) => element.id !== 'shape-30') })
  expect(remote.element('shape-30')).toBeUndefined()

  await saver.edit(opened)

  expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
  expect(remote.element('shape-30')).toBeDefined()
  expect(saver.snapshot().document.elements.map((element) => element.id)).toContain('shape-30')
})

it('keeps the leaders of both when two people drew one at the same time', async () => {
  const remote = server()
  const { saver: theirs } = await start(remote)
  const { saver: mine } = await start(remote)
  const leader = (document: EditorDocument, id: string, x: number) => ({ ...document, elements: [...document.elements,
    createLeaderElement({ id: toElementId(id), points: [{ x, y: 0 }, { x: x + 60, y: -40 }], text: id, order: 90 })] })
  await theirs.edit(leader(theirs.snapshot().document, 'leader-9', 0))

  await mine.edit(leader(mine.snapshot().document, 'leader-9', 200))

  expect(mine.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
  const leaders = remote.now().elements.filter((element) => element.type === 'leader')
  expect(leaders.map((element) => element.x).sort((a, b) => a - b)).toEqual([0, 200])
  expect(new Set(leaders.map((element) => element.id)).size).toBe(2)
})

describe('what others save while the screen is open', () => {
  it('is shown, without saving anything', async () => {
    const { remote, saver } = await start()
    const merged: EditorDocument[] = []
    saver.onMerge = (document) => merged.push(document)
    remote.moveElsewhere('shape-1', 500)

    await saver.refresh()

    expect(saver.snapshot()).toMatchObject({ status: 'saved', merged: 1 })
    expect(saver.snapshot().document.elements.find((element) => element.id === 'shape-1')?.x).toBe(500)
    expect(merged).toEqual([saver.snapshot().document])
    expect(remote.calls).toEqual([])
  })

  it('leaves the screen as it is when nothing is newer, a new drawing\'s unsaved millimetres included', async () => {
    const remote = server({ schemaVersion: 1, camera: { x: 0, y: 0, zoom: 1 }, nextElementSeq: 1, version: 1,
      versionNonce: 1, elements: [] })
    const opened = await remote.api.fetch()
    const saver = new DrawingSaver(remote.api, opened, { ...opened, units: 'mm' })

    await saver.refresh()

    expect(remote.calls).toEqual([])
    expect(saver.snapshot()).toMatchObject({ status: 'saved', merged: 0, document: { units: 'mm' } })
  })

  it('keeps and saves an edit made while their change was being read', async () => {
    const { remote, saver } = await start()
    remote.moveElsewhere('shape-1', 500)
    const refreshing = saver.refresh()
    const editing = saver.edit(added(saver.snapshot().document, 'shape-30'))

    await Promise.all([refreshing, editing])

    expect(remote.element('shape-30')).toBeDefined()
    expect(remote.element('shape-1')?.x).toBe(500)
    expect(saver.snapshot()).toMatchObject({ status: 'saved', conflicts: [] })
  })

  it('stops for the person\'s choice where they changed what is not saved here', async () => {
    const { remote, saver } = await start()
    vi.spyOn(remote.api, 'patch').mockRejectedValueOnce(new Error('offline'))
    await saver.edit(moved(saver.snapshot().document, 'shape-1', 111))
    remote.moveElsewhere('shape-1', 500)

    await saver.refresh()

    expect(saver.snapshot()).toMatchObject({ status: 'conflict', conflicts: ['shape-1'] })
    expect(saver.snapshot().document.elements.find((element) => element.id === 'shape-1')?.x).toBe(111)
    expect(remote.element('shape-1')?.x).toBe(500)
  })

  it('says so when the person may no longer see the drawing, and shows nothing of it', async () => {
    const { remote, saver } = await start()
    const shown = saver.snapshot().document
    remote.moveElsewhere('shape-1', 500)
    vi.spyOn(remote.api, 'fetch').mockRejectedValueOnce(Object.assign(new Error('No access to this workflow.'), { httpStatus: 403 }))

    await saver.refresh()

    expect(saver.snapshot()).toMatchObject({ status: 'failed', failure: 'No access to this workflow.' })
    expect(saver.snapshot().document).toBe(shown)
    expect(remote.calls).toEqual([])
  })
})

describe('what version 7 added', () => {
  const common = { x: 0, y: 0, width: 100, height: 60, rotation: 0, opacity: 1, parentId: null, locked: false,
    hidden: false, version: 1, versionNonce: 1 }
  const line = { stroke: '#111827', strokeWidth: 1, strokeStyle: 'solid', opacity: 1 }
  const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }]
  const drawing = (): BackendEditorDocumentDto => ({ ...draftingDrawingDto(), schemaVersion: 7, elements: [
    { ...common, id: 'shape-1', type: 'wipeout', order: 1, geometry: { points, frame: true }, style: line },
    { ...common, id: 'dim-2', type: 'dimension', order: 2, style: { ...line, fontSize: 12, fontFamily: 'sans-serif', color: '#111827',
      tolerance: { upper: 0.2, lower: 0.1 } }, geometry: { kind: 'ordinate', axis: 'horizontal', vertex: { x: 0, y: 0 },
      from: { x: 50, y: 0 }, to: { x: 50, y: 40 }, offset: 0 } },
    { ...common, id: 'shape-3', type: 'leader', order: 3, style: { ...line, fontSize: 12, fontFamily: 'sans-serif', color: '#111827' },
      geometry: { points: [{ x: 0, y: 60 }, { x: 80, y: 0 }], text: '7', frame: 'circle',
        branches: [[{ x: 20, y: 60 }, { x: 80, y: 0 }],
        [{ x: 40, y: 60 }, { x: 80, y: 0 }]] } },
  ] } as BackendEditorDocumentDto)
  const move = (document: EditorDocument, id: string, x: number): EditorDocument =>
    ({ ...document, elements: document.elements.map((element) => (element.id === id ? { ...element, x } : element)) })
  const saved = (document: EditorDocument) => editorDocumentToBackendSaveInput(document).elements
    .map(({ id, x, geometry, style }) => ({ id, x, geometry, style }))

  it('keeps wipeouts, ordinate dimensions, tolerances and balloon leaders when two changes are put together', () => {
    const base = backendDtoToEditorDocument(drawing())
    const theirs = backendDtoToEditorDocument(drawing())
    const merged = mergeDrawings(base, move(base, 'shape-1', 5), { ...move(theirs, 'shape-3', 7), version: 2 } as never)
    expect(merged.conflicts).toEqual([])
    expect(saved(merged.document)).toEqual(saved(move(move(base, 'shape-1', 5), 'shape-3', 7)))
    const stored = drawing().elements
    expect(saved(merged.document).map((element) => [element.geometry, element.style]))
      .toEqual(stored.map((element) => [element.geometry, element.style]))
  })
})
