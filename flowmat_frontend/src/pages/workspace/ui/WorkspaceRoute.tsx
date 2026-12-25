import { Suspense, lazy } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useWorkflowCanvasQuery } from '../../../entities/workflow/api/useWorkflowCanvasQuery'
import { workspaceRouteView } from '../model/workspaceRouteModel'
import { preloadWorkflowCanvasPage } from './workspacePreload'
import { t } from '../../../shared/i18n/t'

const WorkflowCanvasPage = lazy(() =>
  preloadWorkflowCanvasPage().then((module) => ({ default: module.WorkflowCanvasPage }))
)

export function WorkspaceRoute() {
  const { projectId = '', workflowId = '' } = useParams<{ projectId: string; workflowId: string }>()
  const { data: canvas, isLoading, isError, isFetching, error, refetch } = useWorkflowCanvasQuery(workflowId)
  const view = workspaceRouteView({ isLoading, hasCanvas: Boolean(canvas) })

  if (view === 'loading') {
    return <div className="workspace-loading">{t('Loading canvas...')}</div>
  }

  if (view === 'error' || !canvas) {
    const msg = error instanceof Error ? error.message : t('Failed to load canvas.')
    return (
      <div className="workspace-error ws-load-error">
        <span>{msg}</span>
        <Link to="/" className="ui-back-link">
          {t('Back to home')}
        </Link>
      </div>
    )
  }

  return (
    <Suspense fallback={<div className="workspace-loading">{t('Loading workspace...')}</div>}>
      {isError && (
        // A failed refresh keeps the editor on what was last loaded; the next refresh or Retry brings it up to date.
        <div role="alert" className="workspace-refresh-error">
          {error instanceof Error
            ? t('Could not refresh the canvas: {reason}. Showing what was last loaded.', { reason: error.message })
            : t('Could not refresh the canvas. Showing what was last loaded.')}{' '}
          <button type="button" disabled={isFetching} onClick={() => void refetch()}>
            {isFetching ? t('Retrying...') : t('Retry')}
          </button>
        </div>
      )}
      {/* Another workflow gets an editor of its own: undo, selection and drafts belong to the one they were made in. */}
      <WorkflowCanvasPage key={canvas.workflow.workflowId} canvas={canvas} projectId={projectId} />
    </Suspense>
  )
}
