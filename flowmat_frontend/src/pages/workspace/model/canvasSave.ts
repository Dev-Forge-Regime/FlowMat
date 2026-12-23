// Saving one edit of the workflow canvas when others may have saved meanwhile. The edit is what changed between the
// document it was made on and the one it left; that is merged into the server's drawing (entities/editor-document,
// drawingMerge), so their new shapes stay, and so do mine when both made a shape with the same id.
import type { EditorDocument } from '@dev-forge-regime/flowmat-editor'
import { mergeDrawings, type Renames } from '../../../entities/editor-document/model/drawingMerge'
import type { ServerEditorDocument } from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'

export interface CanvasSaveApi {
  fetch(): Promise<ServerEditorDocument>
  /** The element changes between `base` and `document`. */
  patch(base: ServerEditorDocument, document: EditorDocument): Promise<ServerEditorDocument>
}

export interface CanvasSaveResult {
  saved: ServerEditorDocument
  /** What of the edit was given another id. */
  renames: Renames
  /** The elements someone else changed too: theirs were kept. */
  overtaken: string[]
  /** What to tell the person when something of the edit was not saved. */
  notice: string | null
}

const MOST_RETRIES = 3

/** Saves the edit that turned `from` into `to`, against `latest` or a newer server document. */
export async function saveCanvasEdit(api: CanvasSaveApi, from: EditorDocument, to: EditorDocument,
  latest: ServerEditorDocument): Promise<CanvasSaveResult> {
  let base = latest
  let refusal: string | null = null
  for (let attempt = 0; ; attempt += 1) {
    const { document, conflicts, renames } = mergeDrawings(from, to, base)
    const theirs = new Set(conflicts)
    const merged = theirs.size === 0 ? document : { ...document, elements: [
      ...document.elements.filter((element) => !theirs.has(element.id)),
      ...base.elements.filter((element) => theirs.has(element.id)),
    ] }
    try {
      const saved = await api.patch(base, merged)
      const notice = conflicts.length === 0 ? null
        : `${refusal ?? errorMessage({ message: `${conflicts.join(', ')} was changed by someone else.` })} Their version is shown.`
      return { saved, renames, overtaken: conflicts, notice }
    } catch (error) {
      if (errorStatus(error) !== 409 || attempt === MOST_RETRIES) throw error
      refusal = errorMessage(error, 'The drawing was changed by someone else.')
      base = await api.fetch()
    }
  }
}
