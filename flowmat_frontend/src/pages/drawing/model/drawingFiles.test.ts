import { describe, expect, it } from 'vitest'
import { createEmptyEditorDocument, createLayer, createTextElement, toElementId } from '@dev-forge-regime/flowmat-editor'
import { decodeDxf, fromDxf, toDxf } from '@dev-forge-regime/flowmat-editor/dxf'
import { setLanguageForTest } from '../../../shared/i18n/language'
import { describeLosses, fileName } from './drawingFiles'

describe('the drawing as a DXF file', () => {
  it('keeps Korean layer names and text through a file written as UTF-8 and opened again', () => {
    const drawing = { ...createEmptyEditorDocument({ nextElementSeq: 2 }), units: 'mm' as const,
      layers: [createLayer({ id: 'layer-1', name: '벽체 도면층' })],
      elements: [{ ...createTextElement({ id: toElementId('shape-1'), x: 0, y: 0, width: 80, height: 20, text: '원료 구역', order: 1 }),
        layerId: 'layer-1' }] }

    const bytes = new TextEncoder().encode(toDxf(drawing).dxf)
    const { document } = fromDxf(decodeDxf(bytes))

    expect(document.layers?.map((layer) => layer.name)).toContain('벽체 도면층')
    expect(document.elements[0]).toMatchObject({ type: 'text', text: '원료 구역' })
  })

  it('says in words what the file does not hold', () => {
    setLanguageForTest('ko')
    expect(describeLosses({ 'arrowhead-left-out': 2, 'drawing-scale': 1 })).toBe('선의 화살표 끝 2개, 도면 축척')
    setLanguageForTest('en')
  })

  it('takes its name from the workflow', () => {
    expect(fileName('Line 1/2: press', 'dxf')).toBe('Line 1_2_ press.dxf')
  })
})
