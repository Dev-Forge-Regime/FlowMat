import type { KeyboardEvent } from 'react'

/**
 * Arrow keys, Home and End move between the buttons of the editor's toolbar, as in any toolbar; Tab still visits every
 * one. Taken before the editor sees the key, which would otherwise move the selected shapes.
 */
export function moveInToolbar(event: KeyboardEvent<HTMLElement>) {
  const from = event.target
  if (!(from instanceof HTMLButtonElement) || event.ctrlKey || event.metaKey || event.altKey) return
  const bar = from.closest('[role="toolbar"]')
  if (!bar) return
  const buttons = [...bar.querySelectorAll('button')].filter((button) => !button.disabled)
  const at = buttons.indexOf(from)
  const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0,
    End: buttons.length - 1 }[event.key]
  if (to === undefined) return
  event.preventDefault()
  event.stopPropagation()
  buttons[(to + buttons.length) % buttons.length]?.focus()
}
