import { useEffect, useRef, type KeyboardEvent } from 'react'

/** Ctrl or ⌘ with the arrows and Enter, in words for the form. */
export const LINE_KEYS = 'Ctrl+↑ ↓: the same field of another line · Ctrl+Enter: a new line under this one.'

/**
 * The keys of a form's lines, whose fields carry `data-line` and `data-cell`: Ctrl (or ⌘) with up and down goes to the same field of
 * another line, with Enter it adds one below. `focusLine` puts the focus on a line that the next render draws, so adding, removing
 * or pasting lines never leaves it nowhere. Every other key does what it did.
 */
export function useLineKeys<T extends HTMLElement>(addAfter: (at: number) => void) {
  const box = useRef<T>(null)
  const next = useRef<{ line: number; cell: string } | null>(null)

  const field = (line: number, cell: string) => box.current?.querySelector<HTMLElement>(`[data-line="${line}"][data-cell="${cell}"]`)

  useEffect(() => {
    if (!next.current) return
    const { line, cell } = next.current
    next.current = null
    ;(field(line, cell) ?? field(line, 'item'))?.focus()
  })

  function focusLine(line: number, cell = 'item') {
    next.current = { line, cell }
  }

  function onKeyDown(event: KeyboardEvent<T>) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.nativeEvent.isComposing) return
    const { line, cell } = (event.target as HTMLElement).dataset
    if (line === undefined || cell === undefined) return
    const at = Number(line)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      // Also at the first and last line, where a number field would count up or down instead.
      event.preventDefault()
      const to = at + (event.key === 'ArrowDown' ? 1 : -1)
      ;(field(to, cell) ?? field(to, 'item'))?.focus()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      addAfter(at)
      focusLine(at + 1)
    }
  }

  return { box, onKeyDown, focusLine }
}
