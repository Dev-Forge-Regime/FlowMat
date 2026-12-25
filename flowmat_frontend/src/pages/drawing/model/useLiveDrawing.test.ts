import { describe, expect, it } from 'vitest'
import { editorBusy } from './useLiveDrawing'

/** The parts of the editor that show what the person is doing: which tool is first in the toolbar, and a held grip. */
function editor(selectPressed: boolean, gripHeld = false) {
  return { querySelector: (selector: string) => {
    if (selector.includes('grip--held')) return gripHeld ? {} : null
    return { getAttribute: () => String(selectPressed) }
  } } as unknown as HTMLElement
}

describe('whether the person is in the middle of something', () => {
  it('is while the pointer is held, a grip is in hand or a tool other than Select is chosen', () => {
    expect(editorBusy(editor(true), false)).toBe(false)
    expect(editorBusy(null, false)).toBe(false)
    expect(editorBusy(editor(true), true)).toBe(true)
    expect(editorBusy(editor(false), false)).toBe(true)
    expect(editorBusy(editor(true, true), false)).toBe(true)
  })
})
