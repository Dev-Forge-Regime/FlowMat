import { useEffect, useRef } from 'react'
import type { RunOverlayView } from '../model/useRunOverlay'
import { MoreRows } from '../../../shared/ui/PagedList'
import { t, nameOf } from '../../../shared/i18n/t'

/**
 * Chooses the production run shown over the canvas: each process then carries the mark of its latest step. View only;
 * Esc or Close puts focus back.
 */
export function RunPicker({ list, shownId, onShow, onClose }: {
  list: RunOverlayView['list']
  shownId: string | null
  onShow(productionRunId: string | null): void
  onClose(): void
}) {
  const runs = list.data?.pages.flatMap((page) => page.items) ?? []
  const firstRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    ;(firstRef.current ?? closeRef.current)?.focus()
    return () => previous?.focus?.()
  }, [])

  return (
    <div
      role="dialog"
      aria-label={t('Show a run')}
      className="canvas-reading-popup"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <h3>{t('Show a run')}</h3>
      <p className="canvas-reading-chip__hint">{t('Each process shows how its latest step in the run stands.')}</p>
      <div role="group" aria-label={t('Runs')} className="canvas-reading-kinds">
        {runs.map((run, index) => (
          <button key={run.productionRunId} ref={index === 0 ? firstRef : undefined} type="button"
            aria-pressed={run.productionRunId === shownId} onClick={() => onShow(run.productionRunId)}>
            {run.runNumber} <span className="canvas-reading-chip__hint">{nameOf('runStatus', run.runStatus)}</span>
          </button>
        ))}
      </div>
      <MoreRows query={list} shown={runs.length} />
      {list.isLoading && <p className="canvas-reading-chip__hint">{t('Reading the runs…')}</p>}
      {list.isSuccess && runs.length === 0 && <p className="canvas-reading-chip__hint">{t('This workflow has no production runs yet.')}</p>}
      {shownId && <button type="button" onClick={() => onShow(null)}>{t('Hide run')}</button>}
      <button ref={closeRef} type="button" onClick={onClose}>{t('Close')}</button>
    </div>
  )
}
