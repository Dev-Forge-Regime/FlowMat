import { useCallback, useEffect, useRef } from 'react'
import { useBlocker } from 'react-router-dom'
import type { WorkflowCanvasViewModel } from '../../../entities/workflow/model/types'
import { askConfirm } from '../../../shared/ui/ask'
import { t } from '../../../shared/i18n/t'
import { guardLeaving } from '../../../shared/lib/leaveGuard'
import { forgetForms, forgetGone, formShownFor, hasUnsavedForms, savesSettled, useUnsavedForms } from './unsavedForms'

/**
 * Asks before the flow is left with something typed and not saved. Another screen of the app first waits for the saves on
 * their way; closing or reloading the page asks at once, in the browser's words. The address's search and hash say what is
 * read on the canvas, so changing them is not leaving.
 */
export function useLeaveUnsaved(canvas: WorkflowCanvasViewModel) {
  const nodes = useRef(canvas.nodeMap)
  useEffect(() => { nodes.current = canvas.nodeMap }, [canvas.nodeMap])
  /** The person agreed to leave, and what was typed has not changed since. */
  const agreed = useRef(false)
  // A form its process no longer shows, now that it is a gateway, is nothing the person could still save.
  const unsaved = useCallback(() => hasUnsavedForms((ownerId, part) => {
    const node = nodes.current[ownerId]
    return !node || formShownFor(node.nodeType, part)
  }), [])
  const askToLeave = useCallback(async () => {
    await savesSettled()
    const leave = !unsaved() || await askConfirm({ message: t('There is something you have not saved. Leave the flow?'),
      action: t('Leave without saving'), danger: true, stays: true })
    agreed.current = leave
    return leave
  }, [unsaved])
  useEffect(() => guardLeaving(askToLeave), [askToLeave])

  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname !== nextLocation.pathname && !agreed.current && unsaved())
  /** The move being held now: a second Back while the question is up holds it anew, and one answer serves it. */
  const held = useRef(blocker)
  const asking = useRef(false)
  useEffect(() => {
    held.current = blocker
    if (blocker.state !== 'blocked' || asking.current) return
    asking.current = true
    void (async () => {
      const leave = await askToLeave()
      asking.current = false
      if (held.current.state !== 'blocked') return
      if (leave) held.current.proceed()
      else held.current.reset()
    })()
  }, [askToLeave, blocker])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved()) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  // Also when a form was opened after its process was gone, so nothing is asked about what cannot be saved.
  // Listened to rather than read, so typing does not draw the whole editor again.
  useEffect(() => {
    const owners = new Set([...canvas.nodes, ...canvas.edges].map((one) => one.id))
    const ports = new Set(Object.keys(canvas.portMap))
    forgetGone(owners, ports)
    return useUnsavedForms.subscribe(() => {
      agreed.current = false
      forgetGone(owners, ports)
    })
  }, [canvas])

  // What was typed belongs to this flow's screen.
  useEffect(() => () => forgetForms(() => true), [])
}
