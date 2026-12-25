import { describe, expect, it } from 'vitest'
import { editorBusy } from './useLiveDrawing'

/**
 * The parts of the editor that show what the person is doing: whether Select, the first tool of each toolbar, is chosen
 * (one value for each editor in the page, the one in use last), and a held grip.
 */
function editor(selectPressed: boolean | boolean[], gripHeld = false) {
  const editors = [selectPressed].flat().map((pressed) => ({ querySelector: () => ({ getAttribute: () => String(pressed) }) }))
  return {
    querySelector: () => (gripHeld ? {} : null),
    querySelectorAll: () => editors,
  } as unknown as HTMLElement
}

describe('whether the person is in the middle of something', () => {
  it('is while the pointer is held, a grip is in hand or a tool other than Select is chosen', () => {
    expect(editorBusy(editor(true), false)).toBe(false)
    expect(editorBusy(null, false)).toBe(false)
    expect(editorBusy(editor(true), true)).toBe(true)
    expect(editorBusy(editor(false), false)).toBe(true)
    expect(editorBusy(editor(true, true), false)).toBe(true)
  })

  it('goes by the editor on the paper while drawing there', () => {
    expect(editorBusy(editor([true, false]), false)).toBe(true)
    expect(editorBusy(editor([false, true]), false)).toBe(false)
  })
})
