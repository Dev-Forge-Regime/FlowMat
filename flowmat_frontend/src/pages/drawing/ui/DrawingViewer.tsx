// The drawing for someone who may read it only: look, zoom, print and export. No tool changes the document.
import { useRef, useState } from 'react'
import { PAPER_SIZES, toSvgFragment, fitCamera, type EditorDocument, type PaperSize } from '@dev-forge-regime/flowmat-editor'
import { SvgEditorSurface, useViewport } from '@dev-forge-regime/flowmat-editor/react'
import { t } from '../../../shared/i18n/t'
import { fitsPaper, printDrawing, type PrintChoice } from '../model/drawingFiles'

interface Props {
  document: EditorDocument
  width: number
  height: number
  title: string
  onExportDxf: () => void
}

export function DrawingViewer({ document, width, height, title, onExportDxf }: Props) {
  const view = useViewport(document.camera, width, height)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [paper, setPaper] = useState<PaperSize>('A4')
  const [landscape, setLandscape] = useState(true)
  const [scale, setScale] = useState(() => String(document.drawingScale ?? ''))
  const choice: PrintChoice = { paper, landscape, scale: Number(scale) > 0 ? Number(scale) : undefined }

  function zoomExtents() {
    const { bounds } = toSvgFragment(document.elements, { layers: document.layers, blocks: document.blocks })
    if (bounds) view.setCamera(fitCamera(bounds, width, height))
  }

  return (
    <div className="drawing-viewer">
      <div className="drawing-bar" role="toolbar" aria-label={t('View')}>
        <button type="button" onClick={() => view.zoomBy(1.25)}>{t('Zoom in')}</button>
        <button type="button" onClick={() => view.zoomBy(0.8)}>{t('Zoom out')}</button>
        <button type="button" onClick={zoomExtents}>{t('Show all')}</button>
        <label>
          {t('Paper')}{' '}
          <select value={paper} onChange={(event) => setPaper(event.target.value as PaperSize)}>
            {Object.keys(PAPER_SIZES).map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={landscape} onChange={(event) => setLandscape(event.target.checked)} />
          {t('Landscape')}
        </label>
        <label>
          {t('Scale 1:')} <input size={5} inputMode="decimal" value={scale} onChange={(event) => setScale(event.target.value)} />
        </label>
        <button type="button" onClick={() => printDrawing(document, choice, title)}>{t('Print or save as PDF')}</button>
        <button type="button" onClick={onExportDxf}>{t('Export DXF')}</button>
        {!fitsPaper(document, choice) && <span role="alert">{t('The drawing does not fit the sheet at this scale.')}</span>}
      </div>
      <div className="flowmat-drafting-canvas" ref={view.ref} {...view.gestures}>
        <SvgEditorSurface
          document={{ ...document, camera: view.camera, selectedIds: [] }}
          width={width}
          height={height}
          handles={false}
          onPointerDown={({ originalEvent }) => {
            if (originalEvent.button !== 0) return
            originalEvent.currentTarget.setPointerCapture(originalEvent.pointerId)
            drag.current = { x: originalEvent.clientX, y: originalEvent.clientY }
          }}
          onPointerMove={({ originalEvent }) => {
            const from = drag.current
            if (!from) return
            const shown = originalEvent.currentTarget.getBoundingClientRect()
            const unit = Math.min(shown.width / width, shown.height / height) || 1
            view.panBy((originalEvent.clientX - from.x) / unit, (originalEvent.clientY - from.y) / unit)
            drag.current = { x: originalEvent.clientX, y: originalEvent.clientY }
          }}
          onPointerUp={() => { drag.current = null }}
        />
      </div>
    </div>
  )
}
