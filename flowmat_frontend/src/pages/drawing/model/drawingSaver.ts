// Saving the drawing screen's document (ADR-042): saves go one after another; element changes are sent on their own and a
// change of the drawing's units, scale, layers or blocks as a full save from the server's version. What someone else saved
// meanwhile is brought in; where both changed the same thing, saving stops and the person chooses. Nothing on screen is
// ever thrown away without being asked to.
import type { EditorDocument } from '@dev-forge-regime/flowmat-editor'
import {
  editorElementChanges,
  type ServerEditorDocument,
} from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import { isNewerDrawing } from '../../../entities/editor-document/model/newerDrawing'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { mergeDrawings, withLanded, overSaveLimit, sameDrawing, settingsChanged, type SentSave } from '../../../entities/editor-document/model/drawingMerge'

export interface DrawingApi {
  fetch(): Promise<ServerEditorDocument>
  /** A full save expecting `document.version`. */
  put(document: EditorDocument): Promise<ServerEditorDocument>
  /** The element changes between `base` and `document`. */
  patch(base: ServerEditorDocument, document: EditorDocument): Promise<ServerEditorDocument>
}

export type SaveStatus = 'saved' | 'saving' | 'failed' | 'conflict'

export interface DrawingState {
  /** What is on screen. A new object only when the screen's own edit or someone else's change made it. */
  document: EditorDocument
  status: SaveStatus
  /** Why a save failed: the server's words, or the limit the drawing is over (`overSaveLimit`). */
  failure: string | null
  /** What both changed, while the status is `conflict`. */
  conflicts: string[]
  /** How many times others' changes have been brought in. */
  merged: number
}

const MOST_REBASES = 3

export class DrawingSaver {
  private base: ServerEditorDocument
  private state: DrawingState
  private running: Promise<void> | null = null
  /** An edit was made that no save has taken up yet. */
  private pending = false
  /** What was sent without an answer, in case it arrived. */
  private sent: SentSave[] = []
  /** Told the document on screen is about to take in someone else's change, before it is shown. */
  onMerge: ((document: EditorDocument) => void) | null = null
  private readonly api: DrawingApi
  private readonly listeners = new Set<() => void>()

  constructor(api: DrawingApi, loaded: ServerEditorDocument, shown: EditorDocument = loaded) {
    this.api = api
    this.base = loaded
    this.state = { document: shown, status: 'saved', failure: null, conflicts: [], merged: 0 }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  snapshot = () => this.state

  /** Moves the view. The camera is not part of the drawing, so this saves nothing. */
  look(camera: EditorDocument['camera']) {
    this.set({ document: { ...this.state.document, camera } })
  }

  private set(change: Partial<DrawingState>) {
    this.state = { ...this.state, ...change }
    this.listeners.forEach((listener) => listener())
  }

  /** An edit on screen: shown at once, and saved after whatever is being saved. */
  edit(document: EditorDocument): Promise<void> {
    this.pending = true
    this.set({ document })
    // A conflict waits for the person's choice; the edit is kept.
    return this.state.status === 'conflict' ? Promise.resolve() : this.save()
  }

  /** Saves what is not saved yet. */
  save(): Promise<void> {
    this.running ??= this.run().finally(() => { this.running = null })
    return this.running
  }

  /**
   * Someone else saved: brings their changes into the screen, keeping what is not saved yet, and saves that. Where both
   * changed the same thing the status says so, as after a refused save. Nothing happens while the person has yet to
   * choose; a drawing that could not be read now is read with the next save.
   */
  async refresh(): Promise<void> {
    while (this.running) await this.running
    if (this.state.status === 'conflict') return
    this.running = this.takeIn().finally(() => { this.running = null })
    return this.running
  }

  private async takeIn(): Promise<void> {
    try {
      const latest = await this.api.fetch()
      if ((latest.version ?? 0) > (this.base.version ?? 0) && !this.rebase(this.base, latest)) return
    } catch (error) {
      // A newer screen's drawing, or one this person may no longer see: nothing more can be saved from here.
      if (isNewerDrawing(error) || errorStatus(error) === 403 || errorStatus(error) === 404) {
        this.set({ status: 'failed', failure: errorMessage(error, 'Failed to load the drawing.') })
        return
      }
    }
    // An edit made while the drawing was being read waited for this: save it. Nothing is saved otherwise, so that only
    // looking changes nothing (a new drawing's millimetres are stored with its first shape).
    if (this.pending) await this.run()
  }

  /** Gives up what is on screen and shows the server's drawing. */
  async reload(): Promise<void> {
    await this.running
    try {
      const latest = await this.api.fetch()
      this.base = latest
      this.sent = []
      const { camera, nextElementSeq } = this.state.document
      this.set({ document: { ...latest, camera, nextElementSeq: Math.max(nextElementSeq, latest.nextElementSeq) },
        status: 'saved', failure: null, conflicts: [] })
    } catch (error) {
      this.set({ failure: errorMessage(error, 'Failed to load the drawing.') })
    }
  }

  /** Saves what is on screen over the server's drawing, others' changes included. */
  async overwrite(): Promise<void> {
    await this.running
    try {
      this.set({ status: 'saving', failure: null })
      const latest = await this.api.fetch()
      const sent = this.state.document
      this.base = await this.api.put({ ...sent, version: latest.version, camera: latest.camera })
      this.sent = []
      this.set({ conflicts: [] })
    } catch (error) {
      this.set({ status: 'conflict', failure: errorMessage(error, 'Failed to save the drawing.') })
      return
    }
    await this.save()
  }

  private async run(): Promise<void> {
    // A save went unanswered: the server's drawing is read before anything is compared, so that going back to where an
    // edit began is not taken for no change.
    if (this.sent.length > 0) {
      try {
        this.set({ status: 'saving', failure: null })
        if (!this.rebase(this.base, await this.api.fetch())) return
      } catch (error) {
        this.set({ status: 'failed', failure: errorMessage(error, 'Failed to load the drawing.') })
        return
      }
    }
    let rebases = 0
    for (;;) {
      this.pending = false
      const sent = this.state.document
      try {
        if (sameDrawing(this.base, sent)) {
          this.set({ status: 'saved', failure: null, conflicts: [] })
          return
        }
        const tooLarge = overSaveLimit(sent)
        if (tooLarge) {
          this.set({ status: 'failed', failure: tooLarge })
          return
        }
        this.set({ status: 'saving', failure: null })
        this.sent.push({ against: this.base, document: sent })
        const answer = settingsChanged(this.base, sent)
          ? await this.api.put({ ...sent, version: this.base.version, camera: this.base.camera })
          : editorElementChanges(this.base, sent).changes.length > 0
            ? await this.api.patch(this.base, sent)
            : this.base
        if (sameDrawing(answer, sent)) {
          this.base = answer
          this.sent = []
        } else if (!this.rebase(sent, answer)) {
          return
        }
      } catch (error) {
        // Refused: nothing of it reached the server.
        if (errorStatus(error) === 409) this.sent.pop()
        if (errorStatus(error) !== 409) {
          this.set({ status: 'failed', failure: errorMessage(error, 'Failed to save the drawing.') })
          return
        }
        try {
          const latest = await this.api.fetch()
          if (!this.rebase(this.base, latest)) return
          if (++rebases > MOST_REBASES) {
            this.set({ status: 'failed', failure: errorMessage(error, 'Failed to save the drawing.') })
            return
          }
        } catch (failed) {
          this.set({ status: 'failed', failure: errorMessage(failed, 'Failed to load the drawing.') })
          return
        }
      }
    }
  }

  /**
   * Brings the server's drawing `theirs` into the screen's, both grown from `from`. False when both changed the same
   * thing: the screen is left as it is and the status says so.
   */
  private rebase(from: EditorDocument, theirs: ServerEditorDocument): boolean {
    const { document, conflicts } = mergeDrawings(withLanded(from, this.sent, theirs), this.state.document, theirs)
    if (conflicts.length > 0) {
      this.set({ status: 'conflict', conflicts })
      return false
    }
    this.base = theirs
    this.sent = []
    if (!sameDrawing(document, this.state.document)) {
      this.onMerge?.(document)
      this.set({ document, merged: this.state.merged + 1 })
    }
    return true
  }
}
