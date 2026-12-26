import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { getWorkflowNodeDefinition } from '../../../entities/workflow/model/nodeCatalog'
import type { CanvasNodeViewModel } from '../../../entities/workflow/model/types'
import type { CanvasReading } from '../model/useCanvasReading'
import { formatReadingHash, withViewParams } from '../model/readingHash'
import { ProcessConnections } from './ProcessConnections'
import { t } from '../../../shared/i18n/t'

/** Where the reader moved the passport, in pixels from the canvas's top left corner. */
export type PassportPosition = { left: number; top: number }

const EDGE_GAP = 8
/** The passport's own room to the canvas's edge: 1rem, as `.focus-chip` has it in CSS. */
const homeGap = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
/** Shorter than this, a strip shows too little of the passport to read. */
const SHORTEST = 140
/** A little longer than the camera takes to bring a process into view (`useCanvasViewHandles`). */
const CAMERA_SETTLES_MS = 350

/** Where the passport opens by itself; `maxHeight` when there is only a strip above or below its process (it keeps that
 * height while it is moved, so it does not jump when picked up). */
type OpenPlace = PassportPosition & { maxHeight?: number }

/**
 * Where the passport leaves its own process in sight, above the view tools: the top left unless that covers the process,
 * else the next corner that does not, else the taller strip above or below it, where the passport scrolls. Null is the top
 * left, which the stylesheet gives.
 */
function placeClearOf(chip: HTMLElement, processId: string): OpenPlace | null {
  const canvas = chip.offsetParent as HTMLElement | null
  const node = canvas?.querySelector(`.react-flow__node[data-id="${CSS.escape(processId)}"]`)
  if (!canvas || !node) return null
  const frame = canvas.getBoundingClientRect()
  // Its small toolbar above it counts as the process's place too.
  const taken = [node, canvas.querySelector(`.react-flow__node-toolbar[data-id~="${CSS.escape(processId)}"]`)]
    .flatMap((one) => (one ? [one.getBoundingClientRect()] : []))
  const box = { left: Math.min(...taken.map((one) => one.left)), right: Math.max(...taken.map((one) => one.right)),
    top: Math.min(...taken.map((one) => one.top)), bottom: Math.max(...taken.map((one) => one.bottom)) }
  const gap = homeGap()
  const tools = canvas.querySelector('.diagram-nav')?.getBoundingClientRect()
  const floor = tools ? tools.top - frame.top - EDGE_GAP : canvas.clientHeight - gap
  const width = chip.offsetWidth
  // Its whole height, also while a strip holds it shorter.
  const height = chip.scrollHeight + chip.offsetHeight - chip.clientHeight
  const right = canvas.clientWidth - width - gap
  const above = box.top - frame.top - EDGE_GAP
  const below = box.bottom - frame.top + EDGE_GAP
  const clear = ({ left, top }: PassportPosition) => left + width + EDGE_GAP <= box.left - frame.left
    || left - EDGE_GAP >= box.right - frame.left || top + height <= above || top >= below
  if (clear({ left: gap, top: gap })) return null
  const corner = [{ left: right, top: gap }, { left: gap, top: floor - height }, { left: right, top: floor - height }]
    .find((place) => place.left >= gap && place.top >= gap && clear(place))
  if (corner) return corner
  const roomAbove = above - gap
  const roomBelow = floor - below
  if (Math.max(roomAbove, roomBelow) < SHORTEST) return null
  return roomBelow >= roomAbove ? { left: gap, top: below, maxHeight: roomBelow }
    : { left: gap, top: gap, maxHeight: roomAbove }
}

/** The position kept inside the canvas the passport sits on. */
function within(chip: HTMLElement, next: PassportPosition): PassportPosition {
  const canvas = chip.offsetParent as HTMLElement | null
  if (!canvas) return next
  return {
    left: Math.max(EDGE_GAP, Math.min(next.left, canvas.clientWidth - chip.offsetWidth - EDGE_GAP)),
    top: Math.max(EDGE_GAP, Math.min(next.top, canvas.clientHeight - chip.offsetHeight - EDGE_GAP)),
  }
}

/**
 * archify's Semantic Passport (adapted from archify focus.js and template.source.html, Apache-2.0): one compact surface
 * for the process in hand, with its name and kind, its authored reach upstream and downstream with counts,
 * the reach receipt, and its connected relationships. The single place for a process's reading details. Its handle moves
 * it: drag it, or use the arrow keys (Shift for small steps), and Home puts it back where it opened: the top left, or
 * another place that leaves the process in sight.
 */
export function SemanticPassport({ reading, node, position, onMove, onClose, onFollow }: {
  reading: CanvasReading
  node: CanvasNodeViewModel
  /** Where the reader moved it; null leaves it where it opens, clear of the process. Kept from one process to the next. */
  position: PassportPosition | null
  onMove(position: PassportPosition | null): void
  onClose(): void
  /** Goes to the process at the other end of a relationship. */
  onFollow(processId: string): void
}) {
  const chipRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; originX: number; originY: number; start: PassportPosition;
    previous: PassportPosition | null; moved: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [opened, setOpened] = useState<OpenPlace | null>(null)
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null)

  // Chosen when it opens, again once the camera has moved, and when the canvas changes size; not while the reader pans.
  const processId = node.processId
  const placeItself = useCallback(() => {
    if (chipRef.current) setOpened(placeClearOf(chipRef.current, processId))
  }, [processId])
  useLayoutEffect(() => {
    if (position) return
    placeItself()
    const settled = window.setTimeout(placeItself, CAMERA_SETTLES_MS)
    const canvas = chipRef.current?.offsetParent
    const observer = canvas && typeof ResizeObserver === 'function' ? new ResizeObserver(placeItself) : null
    if (canvas) observer?.observe(canvas)
    return () => {
      window.clearTimeout(settled)
      observer?.disconnect()
    }
  }, [placeItself, position])

  // A smaller canvas (leaving the presentation stage, a wider side panel) keeps a moved passport inside it.
  useEffect(() => {
    const chip = chipRef.current
    const canvas = chip?.offsetParent
    if (!chip || !canvas || !position || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(() => {
      const next = within(chip, position)
      if (next.left !== position.left || next.top !== position.top) onMove(next)
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [onMove, position])

  // Esc while the passport is dragged puts it back where the drag began, before any other Esc handling.
  useEffect(() => {
    if (!dragging) return
    function cancel(event: globalThis.KeyboardEvent) {
      const active = drag.current
      if (event.key !== 'Escape' || !active) return
      event.preventDefault()
      event.stopPropagation()
      drag.current = null
      setDragging(false)
      onMove(active.previous)
    }
    window.addEventListener('keydown', cancel, true)
    return () => window.removeEventListener('keydown', cancel, true)
  }, [dragging, onMove])

  function beginDrag(event: PointerEvent<HTMLButtonElement>) {
    const chip = chipRef.current
    if (event.button !== 0 || !chip || drag.current) return
    event.preventDefault()
    event.stopPropagation()
    drag.current = { pointerId: event.pointerId, originX: event.clientX, originY: event.clientY,
      start: position ?? { left: chip.offsetLeft, top: chip.offsetTop }, previous: position, moved: false }
    setDragging(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current
    const chip = chipRef.current
    if (!active || active.pointerId !== event.pointerId || !chip) return
    const dx = event.clientX - active.originX
    const dy = event.clientY - active.originY
    // archify's threshold: a press that hardly moves is not a drag.
    if (!active.moved && Math.hypot(dx, dy) <= 3) return
    active.moved = true
    event.preventDefault()
    onMove(within(chip, { left: active.start.left + dx, top: active.start.top + dy }))
  }

  function finishDrag(event: PointerEvent<HTMLButtonElement>, cancel: boolean) {
    const active = drag.current
    if (!active || active.pointerId !== event.pointerId) return
    drag.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (cancel) onMove(active.previous)
  }

  function moveWithKeys(event: KeyboardEvent<HTMLButtonElement>) {
    const chip = chipRef.current
    if (!chip) return
    if (event.key === 'Home') {
      event.preventDefault()
      onMove(null)
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const direction = step[event.key]
    if (!direction) return
    event.preventDefault()
    const from = position ?? { left: chip.offsetLeft, top: chip.offsetTop }
    const distance = event.shiftKey ? 4 : 16
    onMove(within(chip, { left: from.left + direction[0] * distance, top: from.top + direction[1] * distance }))
  }

  const counts = reading.counts(processId)
  const relations = reading.relationsOf(processId)
  const state = reading.state
  const reach = state?.kind === 'focus' && state.processId === processId ? state.reach : undefined
  // A connection pinned here (`#relation=`): one of this process's, from either end.
  const pinnedId = reading.pinned && (reading.pinned.from === processId || reading.pinned.to === processId)
    ? reading.pinned.connectionId : null
  const receipt = reach || pinnedId ? reading.view?.text ?? null : null
  const kind = t(getWorkflowNodeDefinition(node.nodeType).label)

  function toggleReach(direction: 'upstream' | 'downstream') {
    if (reach === direction) reading.focus(processId)
    else reading.focus(processId, direction)
  }

  async function copyLink() {
    const hash = pinnedId || (state?.kind === 'focus' && state.processId === processId)
      ? window.location.hash
      : withViewParams(formatReadingHash({ kind: 'focus', processId, reach: null }), reading.run.id, reading.changes.id)
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied('copied')
    } catch {
      setCopied('failed')
    }
    window.setTimeout(() => setCopied(null), 1500)
  }

  return (
    <div ref={chipRef} className="focus-chip relationship-lens" role="region" aria-labelledby="semantic-passport-title"
      data-manual-placement={position ? 'true' : undefined} data-panel-dragging={dragging ? 'true' : undefined}
      style={{ ...opened, ...position, overflowY: opened?.maxHeight ? 'auto' : undefined }}>
      <button type="button" className="relationship-lens-drag-handle"
        aria-label={t('Move semantic passport. Drag, use arrow keys, or press Home to reset.')}
        title={t('Move semantic passport. Drag, use arrow keys, or press Home to reset.')}
        onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)} onKeyDown={moveWithKeys} />
      <div className="relationship-lens-head">
        <div className="relationship-lens-copy">
          <span className="relationship-lens-eyebrow">{t('Semantic passport')}</span>
          <strong className="relationship-lens-title" id="semantic-passport-title">{node.name}</strong>
          {node.description && <span className="semantic-passport-detail">{node.description}</span>}
          <div className="semantic-passport-meta" aria-label={t('Process metadata')}>
            <span data-passport="kind">{kind}</span>
          </div>
          <span className="relationship-lens-summary">
            {t('{outgoing} outgoing · {incoming} incoming', { outgoing: relations.out.length, incoming: relations.in.length })}
            {relations.loop.length > 0 ? ` · ${t('{loop} loop', { loop: relations.loop.length })}` : ''}
          </span>
          <div className="semantic-passport-reach">
            <span className="semantic-passport-reach-label">{t('Authored reach')}</span>
            <div className="semantic-passport-reach-actions" role="group" aria-label={t('Trace authored reachability')}>
              <button type="button" data-reach="upstream" aria-pressed={reach === 'upstream'} disabled={counts.upstream === 0}
                aria-label={counts.upstream === 0 ? t('No upstream processes')
                  : t(counts.upstream === 1 ? 'Trace 1 upstream process' : 'Trace {count} upstream processes', { count: counts.upstream })}
                onClick={() => toggleReach('upstream')}>
                <span>{t('Upstream')}</span><strong>{counts.upstream}</strong>
              </button>
              <button type="button" data-reach="downstream" aria-pressed={reach === 'downstream'} disabled={counts.downstream === 0}
                aria-label={counts.downstream === 0 ? t('No downstream processes')
                  : t(counts.downstream === 1 ? 'Trace 1 downstream process' : 'Trace {count} downstream processes', { count: counts.downstream })}
                onClick={() => toggleReach('downstream')}>
                <span>{t('Downstream')}</span><strong>{counts.downstream}</strong>
              </button>
            </div>
            {receipt && <small className="semantic-passport-reach-status" role="status">{receipt}</small>}
          </div>
        </div>
        <div className="relationship-lens-actions">
          <button type="button" className="relationship-lens-close" aria-label={t('Close semantic passport')} title={t('Close')}
            onClick={onClose}>&#215;</button>
          <button type="button" className="relationship-lens-copy-link"
            aria-label={pinnedId ? t('Copy link to pinned connection') : t('Copy link to focused process')}
            onClick={() => void copyLink()}>
            {copied === 'copied' ? t('Copied') : copied === 'failed' ? t('Copy failed') : t('Copy link')}
          </button>
        </div>
      </div>
      <ProcessConnections key={`passport-${processId}`} relations={relations} nameOf={reading.nameOf}
        pinnedId={pinnedId} onPin={reading.pin} onPreview={reading.previewConnection} onFollow={onFollow} />
    </div>
  )
}
