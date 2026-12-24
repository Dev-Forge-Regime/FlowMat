import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  editorDocumentQueryKey,
  fetchEditorDocument,
  patchEditorElements,
  saveEditorDocument,
} from '../../../entities/editor-document/api/editorDocumentApi'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useWorkflowCanvasQuery } from '../../../entities/workflow/api/useWorkflowCanvasQuery'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { t } from '../../../shared/i18n/t'
import { ErrorState } from '../../../shared/ui/States'
import type { DrawingApi } from '../model/drawingSaver'
import { isNewerDrawing } from '../../../entities/editor-document/model/newerDrawing'
import { DrawingScreen } from './DrawingScreen'

/** `/projects/:projectId/workflows/:workflowId/drawing`: the workflow's drawing. */
export function DrawingRoute() {
  const { projectId = '', workflowId = '' } = useParams<{ projectId: string; workflowId: string }>()
  const queryClient = useQueryClient()
  const workflow = useWorkflowCanvasQuery(workflowId)
  const user = useCurrentUserQuery()
  // Read once when the screen opens: from then on the screen holds the drawing, and a refetch must not replace it.
  const drawing = useQuery({
    queryKey: ['workflow-drawing', workflowId],
    queryFn: () => fetchEditorDocument(workflowId),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const api = useMemo<DrawingApi>(() => {
    // The canvas shows the same document: give it what was just saved.
    const keep = <T,>(saved: T) => {
      queryClient.setQueryData(editorDocumentQueryKey(workflowId), saved)
      return saved
    }
    return {
      fetch: () => fetchEditorDocument(workflowId),
      put: (document) => saveEditorDocument(workflowId, document).then(keep),
      patch: (base, document) => patchEditorElements(workflowId, base, document).then(keep),
    }
  }, [queryClient, workflowId])

  const nodes = workflow.data?.nodes
  const processes = useMemo(() => (nodes ?? []).map((node) => ({ id: node.id, ...node.position, ...node.size })), [nodes])

  const back = `/projects/${projectId}/workflows/${workflowId}`
  const error = drawing.error ?? workflow.error
  if (!drawing.data || !workflow.data || user.isLoading) {
    if (!error) return <div className="workspace-loading">{t('Loading the drawing...')}</div>
    return (
      <div className="app-page">
        {isNewerDrawing(error)
          // Asking again with the same screen reads the same thing: the page has to be loaded again.
          ? <ErrorState message={errorMessage(error, 'Failed to load the drawing.')} action={t('Reload the page')}
              onRetry={() => window.location.reload()} />
          : <ErrorState message={errorMessage(error, 'Failed to load the drawing.')}
              onRetry={() => { void drawing.refetch(); void workflow.refetch() }} />}
        <Link to={back}>{t('Workflow')}</Link>
      </div>
    )
  }

  const role = workflow.data.workflow.currentUserRole
  return (
    <DrawingScreen key={workflowId} workflowId={workflowId} api={api} loaded={drawing.data} title={workflow.data.workflow.workflowName} back={back}
      canEdit={role === 'editor' || role === 'owner'} processes={processes}
      userId={user.data?.userId ?? ''} />
  )
}
