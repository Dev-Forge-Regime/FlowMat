import { useState } from 'react'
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

  const [yamlProblem, setYamlProblem] = useState<string | null>(null)

  function save(text: string, type: string, name: string) {
    const url = URL.createObjectURL(new Blob([text], { type }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  function download() {
    if (!result.data) return
    save(JSON.stringify(result.data, null, 2), 'application/json', `flow-run-${runId}.json`)
  }

  /** The same document as YAML, written by the server (ADR-079 decision 8). */
  async function downloadYaml() {
    setYamlProblem(null)
    try {
      const yaml = await httpClient.get<string>(`/flow-runs/${encodeURIComponent(runId)}/result?format=yaml`)
      save(yaml, 'application/yaml', `flow-run-${runId}.yaml`)
    } catch (error) {
      setYamlProblem(errorMessage(error, t('Could not load the run result.')))
    }
  }

  const failure = result.data?.failure
  return (
    <div style={{ display: 'grid', gap: 6, maxWidth: 640 }}>
      {failure && <div role="alert" aria-label={t('Why the run failed')}
        style={{ border: '1px solid var(--danger-border)', background: 'var(--danger-bg)', color: 'var(--danger)', borderRadius: 8, padding: 10 }}>
        <strong>{t('Why the run failed')}</strong>
        <div>{failure.nodeName && <>{failure.nodeName} · </>}{failure.errorCode}</div>
        {failure.errorMessage && <div>{translateServerMessage(failure.errorMessage)}</div>}
      </div>}
      <div>
        <button type="button" onClick={download} disabled={!result.data}>{t('Download result (JSON)')}</button>
        {' '}
        <button type="button" onClick={() => void downloadYaml()} disabled={!result.data}>{t('Download result (YAML)')}</button>
      </div>
      {yamlProblem && <p role="alert">{yamlProblem}</p>}
      {result.isError && <p role="alert">{errorMessage(result.error, t('Could not load the run result.'))}</p>}
    </div>
  )
}
