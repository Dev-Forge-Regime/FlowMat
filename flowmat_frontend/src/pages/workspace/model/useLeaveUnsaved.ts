import { useEffect, useRef } from 'react'
import { useBlocker } from 'react-router-dom'
import type { WorkflowCanvasViewModel } from '../../../entities/workflow/model/types'
import { askConfirm } from '../../../shared/ui/ask'
import { t } from '../../../shared/i18n/t'
import { forgetForms, forgetGone, hasUnsavedForms, savesSettled, useUnsavedForms } from './unsavedForms'

/**
 * Asks before the flow is left with something typed and not saved. Another screen of the app first waits for the saves on
 * their way; closing or reloading the page asks at once, in the browser's words. The address's search and hash say what is
 * read on the canvas, so changing them is not leaving.
 */
export function useLeaveUnsaved(canvas: WorkflowCanvasViewModel) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname !== nextLocation.pathname && hasUnsavedForms())
  /** The move being held now: a second Back while the question is up holds it anew, and one answer serves it. */
  const held = useRef(blocker)
  const asking = useRef(false)
  useEffect(() => {
    held.current = blocker
    if (blocker.state !== 'blocked' || asking.current) return
    asking.current = true
    void (async () => {
      await savesSettled()
      const leave = !hasUnsavedForms() || await askConfirm({ message: t('There is something you have not saved. Leave the flow?'),
        action: t('Leave without saving'), danger: true, stays: true })
      asking.current = false
      if (held.current.state !== 'blocked') return
      if (leave) held.current.proceed()
      else held.current.reset()
    })()
  }, [blocker])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (hasUnsavedForms()) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  // Also when a form was opened after its process was gone, so nothing is asked about what cannot be saved.
  // Listened to rather than read, so typing does not draw the whole editor again.
  useEffect(() => {
    const owners = new Set([...canvas.nodes, ...canvas.edges].map((one) => one.id))
    const ports = new Set(Object.keys(canvas.portMap))
    forgetGone(owners, ports)
    return useUnsavedForms.subscribe(() => forgetGone(owners, ports))
  }, [canvas])

  // What was typed belongs to this flow's screen.
  useEffect(() => () => forgetForms(() => true), [])
}
