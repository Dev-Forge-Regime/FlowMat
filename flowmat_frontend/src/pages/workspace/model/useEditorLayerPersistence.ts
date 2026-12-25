import { useCallback, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { updateAnchoredDimensions, type EditorDocument, type ElementId } from '@dev-forge-regime/flowmat-editor'
import type { PatchCanvasAnnotationInput } from '../../../entities/canvas-annotation/api/canvasAnnotationApi'
import { editorElementToPatchAnnotationInput } from '../../../entities/canvas-annotation/model/annotationEditorAdapter'
import {
  editorDocumentQueryKey,
  fetchEditorDocument,
  patchEditorElements,
  saveEditorDocument,
} from '../../../entities/editor-document/api/editorDocumentApi'
import { renameDocument, type Renames, type SentSave } from '../../../entities/editor-document/model/drawingMerge'
import {
  isServerEditorDocument,
  type ServerEditorDocument,
} from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import type { CanvasAnnotationViewModel } from '../../../entities/workflow/model/types'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { saveCanvasEdit } from './canvasSave'
import { keepsUnsavedEdit } from './workspaceEditorDocument'
import { t } from '../../../shared/i18n/t'

interface Options {
  workflowId: string
  annotationByElementId: ReadonlyMap<ElementId, CanvasAnnotationViewModel>
  onError?(message: string): void
  /** New elements of an edit were given other ids, someone else having taken theirs: whoever holds the old ones. */
  onRenamed?(renames: Renames): void
  /** An edit is about to be shown and saved: what it leaves. */
  onEdit?(next: EditorDocument): void
  onUpdateAnnotation(annotationId: string, input: PatchCanvasAnnotationInput): Promise<void>
  onDeleteAnnotations(annotationIds: string[]): Promise<void>
}

/** A change to the drawing layer: the editor document as it now is, and the annotations to patch or delete. */
export interface LayerChanges {
  backendDocument?: EditorDocument | null
  annotationDocument?: EditorDocument | null
  annotationIds?: readonly ElementId[]
  deleteAnnotationIds?: readonly ElementId[]
  annotationZIndexById?: ReadonlyMap<ElementId, string>
}

/**
 * Saving the drawing layer. An edit shows at once and is saved as element changes
 * (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md): only what the edit itself changed, merged into the
 * server's drawing, so someone else's elements stay, and a new shape of mine that was given the same id as theirs is
 * saved under another id. Saves go one after another. A passing failure keeps the edit on screen for the next save; where
 * someone changed the same element first, theirs is shown; a refusal shows the server's version again. Annotations are
 * patched one by one from their elements, and deleted by id.
 */
export function useEditorLayerPersistence({ workflowId, annotationByElementId, onError, onRenamed, onEdit, onUpdateAnnotation,
  onDeleteAnnotations }: Options) {
  const queryClient = useQueryClient()
  /** The document the server last gave: what the next save's changes are worked out against. */
  const serverRef = useRef<ServerEditorDocument | null>(null)
  /** The document the oldest edit that is not saved yet was made on. */
  const unsavedRef = useRef<EditorDocument | null>(null)
  /** What was sent without an answer, in case it arrived. */
  const sentRef = useRef<SentSave[]>([])
  /** Every renaming so far, for edits that were waiting with the old ids. */
  const renamesRef = useRef<Renames[]>([])
  const savingRef = useRef<Promise<void>>(Promise.resolve())

  const persistDocument = useCallback((edited: EditorDocument) => {
    const key = editorDocumentQueryKey(workflowId)
    const cached = queryClient.getQueryData<EditorDocument>(key)
    if (isServerEditorDocument(cached)) serverRef.current = cached
    const madeOn = cached ?? serverRef.current
    // The canvas moves shapes its own way: the dimensions that hang on them are measured again here, in the same edit.
    const nextDocument = madeOn ? updateAnchoredDimensions(madeOn, edited) : edited
    onEdit?.(nextDocument)
    const renamedBefore = renamesRef.current.length
    // Show the edit at once: a drag clears its draft before this save returns, and the cache is what is drawn then.
    queryClient.setQueryData(key, { ...nextDocument, selectedIds: [] })
    const save = async () => {
      // A fetch that landed while the save before was on its way is the newer base.
      const latest = queryClient.getQueryData<EditorDocument>(key)
      if (isServerEditorDocument(latest)) serverRef.current = latest
      const base = serverRef.current
      const rename = (document: EditorDocument) =>
        renamesRef.current.slice(renamedBefore).reduce(renameDocument, document)
      const from = unsavedRef.current ?? (madeOn ? rename(madeOn) : null)
      const next = { ...rename(nextDocument), selectedIds: [] }
      try {
        if (!base) {
          const savedDocument = await saveEditorDocument(workflowId, next)
          serverRef.current = savedDocument
          queryClient.setQueryData(key, savedDocument)
          return
        }
        const api = {
          fetch: () => fetchEditorDocument(workflowId),
          patch: (against: ServerEditorDocument, document: EditorDocument) =>
            patchEditorElements(workflowId, against, document),
        }
        const { saved, renames, notice } = await saveCanvasEdit(api, from ?? base, next, base, sentRef.current)
        unsavedRef.current = null
        sentRef.current = []
        serverRef.current = saved
        queryClient.setQueryData(key, saved)
        if (renames.elements.size > 0) {
          renamesRef.current.push(renames)
          onRenamed?.(renames)
        }
        if (notice) onError?.(notice)
      } catch (error) {
        const message = errorMessage(error, t('Failed to save editor document.'))
        const status = errorStatus(error)
        if (keepsUnsavedEdit(status)) {
          // A passing failure: keep the edit on screen; the next save works out its changes again, this edit included.
          unsavedRef.current = from
          onError?.(t('{reason} Your change is kept and will be saved with your next edit.', { reason: message }))
        } else {
          // The change was refused, or kept being overtaken: the server's version is the one to show.
          unsavedRef.current = null
          sentRef.current = []
          void queryClient.invalidateQueries({ queryKey: key })
          onError?.(status === 409 ? t('{reason} Their version is shown.', { reason: message }) : message)
        }
      }
    }
    savingRef.current = savingRef.current.then(save)
    return savingRef.current
  }, [onEdit, onError, onRenamed, queryClient, workflowId])

  const persistAnnotationDocument = useCallback(async (nextDocument: EditorDocument, annotationIds: readonly ElementId[],
    zIndexById?: ReadonlyMap<ElementId, string>) => {
    try {
      await Promise.all(annotationIds.map(async (id) => {
        const annotation = annotationByElementId.get(id)
        const element = nextDocument.elements.find((item) => item.id === id)
        if (!annotation || !element) return
        const patchResult = editorElementToPatchAnnotationInput(element, annotation)
        if (!patchResult.ok) {
          onError?.(patchResult.reason)
          return
        }
        const nextZIndex = zIndexById?.get(id)
        await onUpdateAnnotation(annotation.annotationId, {
          ...patchResult.value,
          style: patchResult.value.style ? { ...annotation.style, ...patchResult.value.style } : patchResult.value.style,
          ...(nextZIndex ? { zIndex: nextZIndex } : {}),
        })
      }))
    } catch (error) {
      onError?.(error instanceof Error ? error.message : t('Failed to save annotation edits.'))
    }
  }, [annotationByElementId, onError, onUpdateAnnotation])

  const persistLayerChanges = useCallback(async ({ backendDocument, annotationDocument, annotationIds = [],
    deleteAnnotationIds = [], annotationZIndexById }: LayerChanges) => {
    const tasks: Array<Promise<unknown>> = []
    if (backendDocument) tasks.push(persistDocument(backendDocument))
    if (annotationDocument && annotationIds.length > 0) {
      tasks.push(persistAnnotationDocument(annotationDocument, annotationIds, annotationZIndexById))
    }
    if (deleteAnnotationIds.length > 0) {
      tasks.push(onDeleteAnnotations(deleteAnnotationIds.map((id) => String(id))).catch((error) => {
        onError?.(error instanceof Error ? error.message : t('Failed to delete annotations.'))
      }))
    }
    await Promise.all(tasks)
  }, [onDeleteAnnotations, onError, persistAnnotationDocument, persistDocument])

  return { persistDocument, persistLayerChanges }
}
