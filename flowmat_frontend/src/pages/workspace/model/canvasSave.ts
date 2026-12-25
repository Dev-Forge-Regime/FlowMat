// Saving one edit of the workflow canvas when others may have saved meanwhile. The edit is what changed between the
// document it was made on and the one it left; that is merged into the server's drawing (entities/editor-document,
// drawingMerge), so their new shapes stay, and so do mine when both made a shape with the same id.
import { updateAnchoredDimensions, type EditorDocument } from '@dev-forge-regime/flowmat-editor'
import { mergeDrawings, withLanded, type Renames, type SentSave } from '../../../entities/editor-document/model/drawingMerge'
import type { ServerEditorDocument } from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { t } from '../../../shared/i18n/t'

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

/**
 * Saves the edit that turned `from` into `to`, against `latest` or a newer server document. `sent` holds what earlier
 * saves of this edit's beginnings sent without an answer; each save sent here is added to it, for the next one should
 * this one go unanswered too. While it holds any, `latest` is not to be trusted: the server is read first, so that an
 * edit which goes back to where it began is not taken for no change.
 */
export async function saveCanvasEdit(api: CanvasSaveApi, from: EditorDocument, to: EditorDocument,
  latest: ServerEditorDocument, sent: SentSave[] = []): Promise<CanvasSaveResult> {
  let base = sent.length > 0 ? await api.fetch() : latest
  let refusal: string | null = null
  for (let attempt = 0; ; attempt += 1) {
    const began = withLanded(from, sent, base)
    const { document, conflicts, renames } = mergeDrawings(began, to, base)
    const theirs = new Set(conflicts)
    // Where their shape is kept over mine, a dimension that had followed mine is measured again.
    const merged = theirs.size === 0 ? document : updateAnchoredDimensions(began, { ...document, elements: [
      ...document.elements.filter((element) => !theirs.has(element.id)),
      ...base.elements.filter((element) => theirs.has(element.id)),
    ] })
    try {
      sent.push({ against: base, document: merged })
      const saved = await api.patch(base, merged)
      const notice = conflicts.length === 0 ? null
        : t('{reason} Their version is shown.', { reason: refusal ?? t('{names} was changed by someone else.', { names: conflicts.join(', ') }) })
      return { saved, renames, overtaken: conflicts, notice }
    } catch (error) {
      // Refused: nothing of this one reached the server.
      if (errorStatus(error) === 409) sent.pop()
      if (errorStatus(error) !== 409 || attempt === MOST_RETRIES) throw error
      refusal = errorMessage(error, t('The drawing was changed by someone else.'))
      base = await api.fetch()
    }
  }
}
