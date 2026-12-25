import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { useWorkflowSync, type GraphChangeMessage } from '../../../entities/workflow/api/useWorkflowSync'
import type { DrawingSaver } from './drawingSaver'

/** How often a change held back for what the person is doing is tried again. */
const RETRY_MS = 300

const ignore = () => {}

/**
 * Whether the person is in the middle of something a change would pull from under: the pointer held on the editor, a grip
 * in hand, or a tool other than Select chosen (a shape being drawn, a command waiting for its points).
 */
export function editorBusy(editor: HTMLElement | null, pointerDown: boolean): boolean {
  if (pointerDown) return true
  if (!editor) return false
  if (editor.querySelector('.flowmat-drafting-grip--held')) return true
  // Select is the first tool of the toolbar; someone who may only read has no other to be in the middle of. While drawing
  // on a layout's paper the editor in use is the one inside, after the model's, which stays out of sight.
  const editors = editor.querySelectorAll('.flowmat-drafting')
  const select = editors[editors.length - 1]?.querySelector('[role="toolbar"] button[aria-pressed]')
  return select?.getAttribute('aria-pressed') === 'false'
}

/**
 * Shows what others save while this screen is open: told over the workflow's channel, the drawing is read again and
 * merged (ADR-042), once the person is not in the middle of something.
 */
export function useLiveDrawing(workflowId: string, saver: DrawingSaver, editor: RefObject<HTMLDivElement | null>) {
  const waiting = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pointerDown = useRef(false)

  const attempt = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (!waiting.current) return
    if (editorBusy(editor.current, pointerDown.current)) {
      timer.current = setTimeout(attempt, RETRY_MS)
      return
    }
    waiting.current = false
    void saver.refresh()
  }, [editor, saver])

  const changed = useCallback(() => {
    waiting.current = true
    attempt()
  }, [attempt])

  useEffect(() => {
    const down = (event: PointerEvent) => { pointerDown.current = editor.current?.contains(event.target as Node) ?? false }
    const up = () => { pointerDown.current = false }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [editor])

  const onGraphChange = useCallback((message: GraphChangeMessage) => {
    if (message.changeType === 'EDITOR_DOCUMENT_UPDATED' || message.changeType === 'RESET_REQUIRED') changed()
  }, [changed])

  // Reading again after (re)connecting covers what was saved while no one was listening.
  useWorkflowSync(workflowId, ignore, undefined, onGraphChange, changed)
}
