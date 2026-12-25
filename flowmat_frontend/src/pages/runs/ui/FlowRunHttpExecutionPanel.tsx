import { dateLocale } from '../../../shared/lib/dateLocale'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useHttpExecutions, useHttpExecutionMutations, useHttpRequestPreview, usePinnedHttpProfileVersion } from '../../../entities/connector/api/useHttpConnectors'
import { blocksHttpTransmission, canApplyHttpExecution, executionSummary, isUnresolved, savedRequestId } from '../../../entities/connector/model/httpExecutionState'
import type { PinnedHttpBinding } from '../../../entities/connector/model/types'
import { useIsProjectOwner } from '../../../entities/project/api/useIsProjectOwner'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { t } from '../../../shared/i18n/t'

export function FlowRunHttpExecutionPanel({ projectId, runId, stepId, sequenceNo, runStatus, stepStatus, binding }: {
  projectId: string; runId: string; stepId: string; sequenceNo: number; runStatus: string; stepStatus: string; binding: PinnedHttpBinding
}) {
  const owner = useIsProjectOwner(projectId)
  const query = useHttpExecutions(runId, stepId)
  const profileVersion = usePinnedHttpProfileVersion(projectId, binding.profileVersionId)
  const { execute, apply } = useHttpExecutionMutations(runId, stepId)
  const attempts = useQuery({ queryKey: ['flow-run-attempts', runId, stepId],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<{ attemptId: string; status: string }[]>>(
      `/flow-runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepId)}/attempts`)) })
  const storageKey = `flowmat.http-request:${projectId}:${runId}:${stepId}`
  const [requestId, setRequestId] = useState<string | null>(() => {
    try { return window.sessionStorage.getItem(storageKey) }
    catch { return null }
  })
  const [confirmed, setConfirmed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const accessDenied = [query.error, attempts.error].some((error) => [401, 403, 404].includes(errorStatus(error) ?? 0))
    || [401, 403].includes(errorStatus(profileVersion.error) ?? 0)
  const profileUnavailable = errorStatus(profileVersion.error) === 404
  const rows = accessDenied ? [] : query.data ?? []
  const latestAttempt = attempts.data?.[attempts.data.length - 1]
  const blockedTransmission = rows.some(blocksHttpTransmission)
  const unappliedTransmission = rows.some((row) => blocksHttpTransmission(row) && !isUnresolved(row))
  const saved = rows.find((row) => row.requestId === requestId)
  const resumeRequest = Boolean(requestId && !saved)
  const currentClaim = latestAttempt && latestAttempt.status === 'running'
    ? rows.some((row) => row.attemptId === latestAttempt.attemptId) : false
  const active = runStatus === 'running' && (stepStatus === 'planned' || stepStatus === 'running')
  const operation = !accessDenied && !profileUnavailable && profileVersion.data?.profileVersionId === binding.profileVersionId
    ? profileVersion.data.operations.find((candidate) => candidate.operationId === binding.operationId) : undefined
  const maySend = !accessDenied && owner && active && !blockedTransmission && !currentClaim && !query.isPending && !query.isError
    && !attempts.isPending && !attempts.isError && Boolean(operation) && !profileVersion.isError
  const pending = execute.isPending || apply.isPending || refreshing
  const checking = query.isFetching || attempts.isFetching || profileVersion.isFetching

  useEffect(() => {
    if (accessDenied) {
      setConfirmed(false)
      setProblem(null)
    }
  }, [accessDenied])

  async function refreshResults() {
    if (pending || checking) return
    setRefreshing(true)
    try {
      await Promise.all([query.refetch(), attempts.refetch(), profileVersion.refetch()])
    } finally {
      setRefreshing(false)
    }
  }

  async function send() {
    if (!maySend || !confirmed || pending) return
    setProblem(null)
    try {
      // A new ID is possible only for an explicit action after the previous result was recovered.
      // A browser/network failure keeps the old ID, including across a page reload in this tab.
      if (saved) window.sessionStorage.removeItem(storageKey)
      const id = savedRequestId(window.sessionStorage, storageKey, () => window.crypto.randomUUID())
      setRequestId(id)
      await execute.mutateAsync(id)
      setConfirmed(false)
    } catch (error) {
      setProblem(`${errorMessage(error, t('Could not confirm the HTTP result.'))} ${t('Retry only with the same request ID; do not start a second request.')}`)
    }
  }

  return <section aria-label={t('HTTP execution for step {sequenceNo}', { sequenceNo })} className="ui-step-part">
    <h4 className="ui-flush">{accessDenied ? t('HTTP execution') : t('HTTP operation: {operationId}', { operationId: binding.operationId })}</h4>
    {!accessDenied && <span className="ui-long-text">{t('Pinned profile revision: {id}', { id: binding.profileVersionId })}</span>}
    {profileVersion.isPending && <p>{t('Checking the pinned HTTP destination...')}</p>}
    {profileVersion.isError && <p role="alert">{errorMessage(profileVersion.error, t('Could not verify the HTTP destination. Sending is blocked.'))}</p>}
    {operation && <strong className="ui-long-text">{operation.method} {profileVersion.data!.baseOrigin}{operation.relativePath}</strong>}
    {!accessDenied && !profileVersion.isPending && !profileVersion.isError && !operation && <p role="alert">{t('The pinned HTTP operation is unavailable. Sending is blocked.')}</p>}
    {query.isPending && <p>{t('Loading HTTP results...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load HTTP results. Sending is blocked until results can be checked.'))}</p>}
    {attempts.isError && <p role="alert">{errorMessage(attempts.error, t('Could not check the current attempt.'))}</p>}
    {!accessDenied && !profileUnavailable && owner && active && <HttpRequestPreview key={JSON.stringify([projectId, runId, stepId, binding.processId,
      binding.profileVersionId, binding.operationId, runStatus, stepStatus, pending])}
      runId={runId} stepId={stepId} disabled={pending} />}
    {rows.map((row) => <article key={row.executionId} className="ui-stack--tight ui-field--shrink">
      <p role="status" className="ui-flush">{executionSummary(row)}</p>
      <small className="ui-long-text">{t('Request ID: {id}', { id: row.requestId })}</small>
      <small>{t('Started: {time}', { time: new Date(row.startedAt).toLocaleString(dateLocale()) })}{row.completedAt ? ` · ${t('Ended: {completedAt}', { completedAt: new Date(row.completedAt).toLocaleString(dateLocale()) })}` : ''}</small>
      {row.errorCode && <span>{row.errorCode}</span>}
      {row.outputJson && <details><summary>{t('Mapped output')}</summary>
        <pre className="ui-preserve ui-long-text">{row.outputJson}</pre>
      </details>}
      {owner && active && canApplyHttpExecution(row) && <button type="button" disabled={pending}
        onClick={async () => {
          setProblem(null)
          try { await apply.mutateAsync(row.executionId) }
          catch (error) { setProblem(errorMessage(error, t('Could not apply the saved result. No HTTP request was resent.'))) }
        }}>{apply.isPending ? t('Applying...') : t('Apply saved result')}</button>}
    </article>)}
    {unappliedTransmission && <p role="status">{t('A previous HTTP transmission has not been applied. Another request is blocked; check the recorded result.')}</p>}
    {!owner && <p>{t('Only the project owner can send an HTTP request or apply a saved result.')}</p>}
    {owner && maySend && <>
      {resumeRequest && <p>{t('A previous browser request has no confirmed result. Retrying uses its saved request ID.')}</p>}
      <label className="ui-confirm">
        <input type="checkbox" checked={confirmed} disabled={pending} onChange={(event) => setConfirmed(event.target.checked)} />
        {t('I understand this sends an external HTTP request')}
      </label>
      <button type="button" disabled={pending || !confirmed} onClick={() => { void send() }}>
        {execute.isPending ? t('Waiting for HTTP result...') : resumeRequest ? t('Retry same request') : rows.length ? t('Execute next attempt') : t('Execute HTTP request')}
      </button>
    </>}
    <button type="button" disabled={checking || pending} onClick={() => { void refreshResults() }}>{t('Refresh saved results')}</button>
    {!accessDenied && problem && <p role="alert">{problem}</p>}
  </section>
}

function HttpRequestPreview({ runId, stepId, disabled }: { runId: string; stepId: string; disabled: boolean }) {
  // Its keyed parent unmounts this mutation observer when the run, binding or status changes.
  // A late response from that context cannot populate the current step's preview.
  const preview = useHttpRequestPreview(runId, stepId)
  const result = preview.isSuccess ? preview.data : undefined
  return <div className="ui-stack--snug ui-field--shrink">
    <button type="button" disabled={disabled || preview.isPending} onClick={() => { preview.mutate() }}>
      {preview.isPending ? t('Preparing HTTP request preview...') : t('Preview HTTP request')}
    </button>
    <small>{t('This preview does not send a request or reserve an attempt. Execution checks permissions, configuration and the current step again.')}</small>
    {preview.isError && <p role="alert">{errorMessage(preview.error, t('Could not preview the HTTP request.'))}</p>}
    {result && <div aria-label={t('HTTP request preview')} className="ui-stack--tight ui-field--shrink">
      <strong className="ui-long-text">{result.method} {result.target}</strong>
      <small className="ui-long-text">{t('Profile revision: {revision} · Operation: {operation}', { revision: result.profileVersionId, operation: result.operationId })}</small>
      {result.hasRequestBody
        ? <pre aria-label={t('HTTP request preview JSON')} className="ui-flush ui-preserve ui-long-text">{result.requestJson}</pre>
        : <p className="ui-flush">{t('No request body (GET).')}</p>}
    </div>}
  </div>
}
