import { useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import { t } from '../../../shared/i18n/t'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { errorMessage } from '../../../shared/lib/errorMessage'

interface RunResult {
  failure: { errorCode: string | null; errorMessage: string | null; nodeName: string | null } | null
}

/**
 * Why the run failed, and its result as a file (docs/domain/run-result-export.md). The file is the server's document
 * as it is, so it carries the revision, pack and executor versions that reproduce the run.
 */
export function FlowRunResultPanel({ runId, runStatus, stepsVersion }: { runId: string; runStatus: string; stepsVersion: string }) {
  const result = useQuery({
    queryKey: ['flow-run-result', runId, runStatus, stepsVersion],
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<RunResult & Record<string, unknown>>>(
      `/flow-runs/${encodeURIComponent(runId)}/result`)),
  })

  function download() {
    if (!result.data) return
    const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `flow-run-${runId}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const failure = result.data?.failure
  return (
    <div style={{ display: 'grid', gap: 6, maxWidth: 640 }}>
      {failure && <div role="alert" aria-label={t('Why the run failed')}
        style={{ border: '1px solid #fca5a5', background: '#fef2f2', color: '#991b1b', borderRadius: 8, padding: 10 }}>
        <strong>{t('Why the run failed')}</strong>
        <div>{failure.nodeName && <>{failure.nodeName} · </>}{failure.errorCode}</div>
        {failure.errorMessage && <div>{translateServerMessage(failure.errorMessage)}</div>}
      </div>}
      <div>
        <button type="button" onClick={download} disabled={!result.data}>{t('Download result (JSON)')}</button>
      </div>
      {result.isError && <p role="alert">{errorMessage(result.error, t('Could not load the run result.'))}</p>}
    </div>
  )
}
