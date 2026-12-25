import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { httpAttentionKey, httpReviewStates, useHttpExecutionAttention, type HttpReviewState } from '../../../entities/connector/api/useHttpExecutionAttention'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { t, nameOf } from '../../../shared/i18n/t'

const stateLabels: Record<HttpReviewState, string> = {
  ALL: 'All needing review', PENDING: 'Pending', OUTCOME_UNKNOWN: 'Outcome unknown', APPLY_FAILED: 'Apply failed', LATE: 'Late result',
}
const cell = { padding: '8px 6px', textAlign: 'left', overflowWrap: 'anywhere' } as const

export function HttpExecutionAttentionPanel({ projectId }: { projectId: string }) {
  const me = useCurrentUserQuery()
  const userId = !me.isError ? me.data?.userId ?? '' : ''
  return <ReviewList key={`${userId}:${projectId}`} projectId={projectId} userId={userId} />
}

function ReviewList({ projectId, userId }: { projectId: string; userId: string }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<HttpReviewState>('ALL')
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const cursor = cursors[cursors.length - 1]
  const query = useHttpExecutionAttention(userId, projectId, state, cursor, open)
  const current = open && !query.isError && !query.isFetching ? query.data : undefined
  const items = current?.items ?? []
  const busy = query.isFetching

  async function refresh() {
    if (!open || busy || !userId) return
    const queryKey = [...httpAttentionKey, userId, projectId]
    await client.cancelQueries({ queryKey })
    await client.invalidateQueries({ queryKey, refetchType: 'none' })
    if (cursor !== null) setCursors([null])
    else await query.refetch()
  }

  return <section aria-label={t('HTTP requests needing review')} className="ui-review-box">
    <h2 className="ui-flush">{t('HTTP requests needing review')}</h2>
    <p className="ui-flush">{t('Review pending, uncertain and unapplied results. Opening this list never resends a request.')}</p>
    <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      {open ? t('Close review list') : t('Open review list')}
    </button>
    {open && <>
      <div className="ui-toolbar-end ui-toolbar-end--spaced ui-field--shrink">
        <label className="ui-field ui-field--shrink">{t('HTTP review state')}
          <select value={state} onChange={(event) => {
            setState(event.target.value as HttpReviewState)
            setCursors([null])
          }} data-width="contain">
            {httpReviewStates.map((value) => <option key={value} value={value}>{t(stateLabels[value])}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy || !userId} onClick={() => { void refresh() }}>{t('Refresh review list')}</button>
      </div>
      {!userId && <p role="alert">{t('Sign in to review this project\'s HTTP requests.')}</p>}
      {userId && (query.isPending || busy) && <p role="status">{t('Loading HTTP review list...')}</p>}
      {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load the HTTP review list.'))}</p>}
      {current && items.length === 0 && <p>{t('No HTTP requests need review.')}</p>}
      {items.length > 0 && <div className="ui-compare__scroll ui-field--shrink">
        <table aria-label={t('HTTP review results')} data-width="full" data-layout="wide-fixed">
          <thead><tr>{['Operation', 'Workflow', 'Run', 'Step', 'Transport', 'Application', 'Started', 'Review']
            .map((label) => <th key={label} scope="col" style={cell}>{t(label)}</th>)}</tr></thead>
          <tbody>{items.map((item) => {
            const params = new URLSearchParams({ view: 'flow-runs', workflowId: item.workflowId, flowRunId: item.flowRunId, stepId: item.stepId })
            return <tr key={item.executionId}>
              <th scope="row" style={cell}>{item.operationId}</th>
              <td style={cell}>{item.workflowId}</td>
              <td style={cell}>{item.flowRunId}<br /><small>{nameOf('runStatus', item.runStatus)}</small></td>
              <td style={cell}>{item.stepId}<br /><small>{nameOf('stepStatus', item.stepStatus)}</small></td>
              <td style={cell}>{nameOf('httpTransport', item.transportStatus)}{item.httpStatus !== null ? ` · HTTP ${item.httpStatus}` : ''}</td>
              <td style={cell}>{nameOf('httpApply', item.applyStatus)}</td>
              <td style={cell}>{new Date(item.startedAt).toLocaleString(dateLocale())}</td>
              <td style={cell}><Link to={`/projects/${encodeURIComponent(projectId)}/runs?${params.toString()}`}>{t('Open run')}</Link></td>
            </tr>
          })}</tbody>
        </table>
      </div>}
      <div className="ui-control-row">
        <button type="button" disabled={busy || cursors.length === 1} onClick={() => setCursors((values) => values.slice(0, -1))}>{t('Back')}</button>
        <span>{t('Page {page}', { page: cursors.length })}</span>
        <button type="button" disabled={busy || !current?.nextCursor} onClick={() => {
          if (current?.nextCursor) setCursors((values) => [...values, current.nextCursor])
        }}>{t('Next')}</button>
      </div>
    </>}
  </section>
}
