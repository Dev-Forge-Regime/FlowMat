import { presetLabel, type CanvasPreset } from './StylePresetMenu'
import { t } from '../../../shared/i18n/t'

/**
 * archify's diagram view controls (adapted from archify template.source.html and viewer.css, Apache-2.0): one dock at
 * the canvas's bottom right with the reading modes (ROUTE, MAP, LENS, and FlowMat's RUNS and CHANGES), the process index
 * (INDEX), the guided views (VIEWS), the finder, the guide, a zoom stepper whose middle shows the reading depth (MAP below 100%, READ, FULL from
 * 175%) and the zoom, and archify's toolbar controls: the visual style, export, motion (LIVE or STILL) and the
 * presentation stage.
 */
function readingDepth(zoom: number): string {
  if (zoom < 1) return t('MAP')
  return zoom >= 1.75 ? t('FULL') : t('READ')
}

export function DiagramNav({
  routeActive, onRoute, mapOpen, onMap, lensActive, onLens, runsActive, onRuns, changesActive, onChanges, indexOpen, onIndex,
  viewsOpen = false, onViews, onFind, onGuide,
  zoom, onZoomOut, onReset, onZoomIn, preset, styleOpen, onStyle, exportOpen, onExport, motion, presenting, onPresent,
}: {
  routeActive: boolean
  onRoute(): void
  mapOpen: boolean
  onMap(): void
  lensActive: boolean
  onLens(): void
  runsActive: boolean
  onRuns(): void
  changesActive: boolean
  onChanges(): void
  indexOpen: boolean
  onIndex(): void
  /** archify's guided views: the workflow's chapters. */
  viewsOpen?: boolean
  onViews?(): void
  onFind(): void
  onGuide(): void
  zoom: number
  onZoomOut(): void
  onReset(): void
  onZoomIn(): void
  preset: CanvasPreset
  styleOpen: boolean
  onStyle(): void
  exportOpen: boolean
  onExport(): void
  motion: { still: boolean; reduced: boolean; onToggle(): void }
  presenting: boolean
  onPresent(): void
}) {
  const motionLabel = motion.reduced ? t('Motion paused by reduced-motion preference')
    : motion.still ? t('Resume motion') : t('Pause motion')
  const percent = `${Math.round(zoom * 100)}%`
  return (
    <div className="diagram-nav" role="toolbar" aria-label={t('Diagram view controls')}>
      <button type="button" className="diagram-nav-mode" data-mode="route" aria-pressed={routeActive}
        aria-label={t('Trace a directed route')} title={t('Trace route')} onClick={onRoute}>{t('ROUTE')}</button>
      <button type="button" className="diagram-nav-mode" data-mode="map" aria-expanded={mapOpen}
        aria-label={t('Open semantic radar')} title={t('Semantic radar (M)')} onClick={onMap}>{t('MAP')}</button>
      <button type="button" className="diagram-nav-mode" data-mode="lens" aria-pressed={lensActive}
        aria-label={lensActive ? t('Open active semantic lens') : t('Open semantic lens')} title={t('Semantic lens')} onClick={onLens}>{t('LENS')}</button>
      <button type="button" className="diagram-nav-mode" data-mode="runs" aria-pressed={runsActive}
        aria-label={t('Show a production run')} title={t('Show a run over the canvas')} onClick={onRuns}>{t('RUNS')}</button>
      <button type="button" className="diagram-nav-mode" data-mode="changes" aria-pressed={changesActive}
        aria-label={t('Compare with a revision')} title={t('Compare the draft with a published revision')} onClick={onChanges}>{t('CHANGES')}</button>
      <button type="button" className="diagram-nav-mode" data-mode="index" aria-expanded={indexOpen}
        aria-label={t('Open process index')} title={t('Process index')} onClick={onIndex}>{t('INDEX')}</button>
      {onViews && (
        <button type="button" className="diagram-nav-mode" data-mode="views" aria-expanded={viewsOpen}
          aria-label={t('Open guided views')} title={t('Guided views: the workflow in chapters')} onClick={onViews}>{t('VIEWS')}</button>
      )}
      <button type="button" className="diagram-nav-find" aria-label={t('Find a node')} title={t('Find a node (/)')} onClick={onFind}>
        <span className="diagram-nav-icon find" aria-hidden="true" />
      </button>
      <button type="button" aria-label={t('Open diagram guide')} title={t('Diagram guide (?)')} onClick={onGuide}>
        <span className="diagram-nav-icon guide" aria-hidden="true" />
      </button>
      <button type="button" data-view="out" aria-label={t('Zoom out')} title={t('Zoom out (-)')} disabled={zoom <= 0.25} onClick={onZoomOut}>
        <span className="diagram-nav-icon minus" aria-hidden="true" />
      </button>
      <button type="button" data-view="reset" aria-label={t('{depth} {percent}. Reset diagram view', { depth: readingDepth(zoom), percent })}
        title={t('Reset view (0)')} onClick={onReset}>
        <span className="diagram-nav-detail">{readingDepth(zoom)}</span>
        <span className="diagram-nav-percent">{percent}</span>
      </button>
      <button type="button" data-view="in" aria-label={t('Zoom in')} title={t('Zoom in (+)')} disabled={zoom >= 3} onClick={onZoomIn}>
        <span className="diagram-nav-icon plus" aria-hidden="true" />
      </button>
      <button type="button" className="diagram-nav-style" aria-haspopup="menu" aria-expanded={styleOpen}
        aria-label={t('Visual style: {style}. Choose visual style', { style: presetLabel(preset) })} title={t('Choose visual style (S cycles)')}
        onClick={onStyle}>
        <span className="preset-control-mark" data-preset={preset} aria-hidden="true" />
      </button>
      <button type="button" className="diagram-nav-export" aria-haspopup="menu" aria-expanded={exportOpen}
        aria-label={t('Export diagram')} title={t('Export diagram (E)')} onClick={onExport}>
        <span className="diagram-nav-icon export" aria-hidden="true" />
      </button>
      <button type="button" className="diagram-nav-motion" aria-pressed={!motion.still} aria-label={motionLabel}
        title={motionLabel} disabled={motion.reduced} onClick={motion.onToggle}>
        <span className="motion-control-dot" aria-hidden="true" />
        <span>{motion.still ? t('STILL') : t('LIVE')}</span>
      </button>
      <button type="button" className="diagram-nav-present" aria-pressed={presenting}
        aria-label={presenting ? t('Exit presentation stage') : t('Enter presentation stage')}
        title={presenting ? t('Exit presentation stage (F or Escape)') : t('Presentation stage (F)')} onClick={onPresent}>
        <span className={`diagram-nav-icon ${presenting ? 'present-exit' : 'present'}`} aria-hidden="true" />
      </button>
    </div>
  )
}
