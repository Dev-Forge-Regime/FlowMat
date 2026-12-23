import { useRetireWorkflowRevisionMutation } from '../../../entities/workflow/api/useWorkflowRevisions'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { WorkflowRevisionDto } from '../../../shared/types/api'
import { revisionCounts, revisionLine } from '../model/revisionModel'
import { t } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

/**
 * Every revision of the workflow, newest first, with retiring (docs/domain/workflow-revision.md V4·V5): a retired
 * revision starts no new runs, and runs already on it keep following it.
 */
export function RevisionList({ workflowId, revisions }: { workflowId: string; revisions: WorkflowRevisionDto[] }) {
  const retire = useRetireWorkflowRevisionMutation(workflowId)
  if (revisions.length === 0) return null
  return (
    <details className="ui-caption">
      <summary>{t('Revisions ({counts})', { counts: revisionCounts(revisions) })}</summary>
      <ul aria-label={t('Workflow revisions')} className="ui-line-list ui-line-list--under">
        {revisions.map((revision) => (
          <li key={revision.workflowRevisionId} aria-label={`v${revision.revisionNo} ${revision.status}`}
            style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', opacity: revision.status === 'retired' ? 0.6 : 1 }}>
            <strong>v{revision.revisionNo}</strong>
            <span>{revisionLine(revision)}</span>
            {revision.status === 'published' && (
              <button type="button" data-act="tiny" disabled={retire.isPending} onClick={async () => {
                if (await askConfirm({ action: t('Retire revision'),
                  message: t('Retire v{revision}? New runs can no longer start on it; runs already on it keep it.', { revision: revision.revisionNo }) })) {
                  retire.mutate(revision.workflowRevisionId)
                }
              }}>{t('Retire')}</button>
            )}
          </li>
        ))}
      </ul>
      {retire.isError && (
        <p role="alert" className="ui-danger ui-under">{errorMessage(retire.error, t('The revision could not be retired.'))}</p>
      )}
    </details>
  )
}
