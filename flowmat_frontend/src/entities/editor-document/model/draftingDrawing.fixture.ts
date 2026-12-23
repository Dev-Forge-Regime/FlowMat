// A server answer holding everything the drawing screen can put in a drawing, for tests that it survives.
import type { BackendEditorDocumentDto, BackendEditorElementDto } from './editorDocumentBackendAdapter'

const BOX = { rotation: 0, opacity: 1, parentId: null, locked: false, hidden: false }
const STROKE = { stroke: '#111827', strokeWidth: 1, strokeStyle: 'solid', opacity: 1 }
const SHAPE = { ...STROKE, fill: 'none' }

function element(id: string, type: BackendEditorElementDto['type'], order: number, geometry: Record<string, unknown>,
  style: unknown, more: Record<string, unknown> = {}): BackendEditorElementDto {
  return { ...BOX, id, type, x: 10 * order, y: 20, width: 100, height: 50, order, geometry, style,
    version: order, versionNonce: 1000 + order, ...more }
}

export function draftingDrawingDto(): BackendEditorDocumentDto {
  const dimension = { kind: 'linear', axis: 'horizontal', from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, offset: 30,
    text: 'W', precision: 1 }
  const dimensionStyle = { ...STROKE, color: '#111827', fontFamily: 'sans-serif', fontSize: 14 }
  return {
    schemaVersion: 2,
    camera: { x: 0, y: 0, zoom: 1 },
    nextElementSeq: 20,
    version: 7,
    versionNonce: 4,
    units: 'mm',
    drawingScale: 100,
    layers: [
      { id: 'walls', name: '벽', visible: true, locked: false, color: '#b91c1c', lineType: 'dashdot', lineWeight: 0.5 },
      { id: 'hidden', name: '숨김', visible: false, locked: false },
      { id: 'locked', name: '잠금', visible: true, locked: true },
    ],
    blocks: [
      {
        id: 'block-1', name: '탱크', base: { x: 0, y: 0 },
        elements: [
          { ...BOX, id: 'shape-1', type: 'ellipse', x: 0, y: 0, width: 40, height: 40, order: 1, geometry: {}, style: SHAPE },
          { ...BOX, id: 'shape-2', type: 'insert', x: 0, y: 0, width: 10, height: 10, order: 2,
            geometry: { blockId: 'gone', scale: 1 }, style: {} },
        ],
      },
    ],
    // A field of a newer client, which the server keeps and gives back.
    ...({ paper: { size: 'A1' } } as object),
    elements: [
      element('shape-1', 'rectangle', 1, { cornerRadius: 0 },
        { ...SHAPE, lineWeight: 0.35, hatch: { pattern: 'cross', angle: 45, spacing: 8, color: '#111827' } },
        { layerId: 'walls', byLayer: { color: true, lineWeight: true }, tag: 'A-1' }),
      element('shape-2', 'dimension', 2, dimension, dimensionStyle),
      element('shape-3', 'polyline', 3, { points: [{ x: 0, y: 0, bulge: 0.5 }, { x: 100, y: 50 }], closed: false }, SHAPE),
      element('insert-4', 'insert', 4, { blockId: 'block-1', scale: 2, mirrored: true, attributes: { number: 'T-101', note: '' } }, {}),
      element('shape-5', 'rectangle', 5, { cornerRadius: 0 }, SHAPE, { layerId: 'hidden' }),
      element('shape-6', 'rectangle', 6, { cornerRadius: 0 }, SHAPE, { layerId: 'locked' }),
      element('shape-7', 'rectangle', 7, { cornerRadius: 2, chamfer: 3 }, SHAPE),
    ],
  }
}

/** The answer as a request would send it: without what a response adds. */
export function asSaved(dto: BackendEditorDocumentDto) {
  const { version, versionNonce: _nonce, elements, ...rest } = dto
  return {
    ...rest,
    expectedVersion: version,
    elements: elements.map(({ version: _version, versionNonce: _elementNonce, ...element }) => element),
  }
}
