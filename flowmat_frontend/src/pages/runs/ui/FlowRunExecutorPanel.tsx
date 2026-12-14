import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import { t } from '../../../shared/i18n/t'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { errorMessage } from '../../../shared/lib/errorMessage'

/** A node's executor as the run's revision pinned it (docs/architecture/adr/ADR-082-node-executor-spi.md decision 4). */
export interface PinnedExecutor { executorId: string; executorVersion: string }

export function pinnedExecutor(snapshot: unknown, nodeId: string): PinnedExecutor | null {
  if (!snapshot || typeof snapshot !== 'object' || !('nodeExecutors' in snapshot)) return null
  const pins = (snapshot as { nodeExecutors?: unknown }).nodeExecutors
  if (!Array.isArray(pins)) return null
  const pin = pins.find((entry: unknown) => entry && typeof entry === 'object'
    && (entry as { processId?: unknown }).processId === nodeId) as { executorId?: unknown; executorVersion?: unknown } | undefined
  return pin && typeof pin.executorId === 'string' && typeof pin.executorVersion === 'string'
    ? { executorId: pin.executorId, executorVersion: pin.executorVersion } : null
}

interface ExecutorCall {
  callId: string
  requestId: string
  status: string
  errorCode: string | null
  errorMessage: string | null
}

/**
 * Runs a step through its node's executor. The request id is kept in this tab until an answer arrives, so a lost answer
 * is asked again with the same id and the executor never runs twice for one click (ADR-082 decision 3).
 */
export function FlowRunExecutorPanel({ runId, stepId, sequenceNo, runStatus, stepStatus, executor, onChanged }: {
  runId: string; stepId: string; sequenceNo: number; runStatus: string; stepStatus: string
  executor: PinnedExecutor; onChanged(): Promise<void>
}) {
  const queryClient = useQueryClient()
  const path = `/flow-runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepId)}/executor-calls`
  const key = ['flow-run-executor-calls', runId, stepId]
  const calls = useQuery({ queryKey: key,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<ExecutorCall[]>>(path)) })
  const storageKey = `flowmat.executor-request:${runId}:${stepId}`
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const last = calls.data?.[calls.data.length - 1]
  const open = last && ['PENDING', 'ACCEPTED', 'OUTCOME_UNKNOWN'].includes(last.status)
  const active = runStatus === 'running' && (stepStatus === 'planned' || stepStatus === 'running')

  function requestId(): string {
    try {
      const saved = window.sessionStorage.getItem(storageKey)
      if (saved) return saved
      const fresh = window.crypto.randomUUID()
      window.sessionStorage.setItem(storageKey, fresh)
      return fresh
    } catch {
      return window.crypto.randomUUID()
    }
  }

  async function run() {
    if (pending) return
    setPending(true)
    setProblem(null)
    try {
      // An open call is asked about with its own id; otherwise this click's id.
      const id = open && last ? last.requestId : requestId()
      await httpClient.post<ApiEnvelope<ExecutorCall>>(path, { requestId: id })
      try { window.sessionStorage.removeItem(storageKey) } catch { /* the id is only a convenience */ }
      await queryClient.invalidateQueries({ queryKey: key })
      await onChanged()
    } catch (error) {
      setProblem(errorMessage(error, t('Could not run the step.')))
    } finally {
      setPending(false)
    }
  }

  return (
    <div role="group" aria-label={t('Executor of step {no}', { no: sequenceNo })} style={{ marginTop: 8, display: 'grid', gap: 4 }}>
      <div>{t('Runs by executor')} <code>{executor.executorId} {executor.executorVersion}</code></div>
      {(active || open) && <button type="button" onClick={() => void run()} disabled={pending || calls.isPending}>
        {open ? t('Ask the executor again') : t('Run step {no}', { no: sequenceNo })}
      </button>}
      {last && <div>
        {t('Last call')}: {last.status}
        {last.errorCode && <> · {last.errorCode}</>}
        {last.errorMessage && <> · {translateServerMessage(last.errorMessage)}</>}
      </div>}
      {problem && <p role="alert">{problem}</p>}
    </div>
  )
}
