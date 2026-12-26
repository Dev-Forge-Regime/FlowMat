import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useHttpProfiles } from '../../../entities/connector/api/useHttpConnectors'
import { useProjectRole } from '../../../entities/project/api/useProjectRole'
import { useNodeExecutors, useProcessExecutor, useSaveProcessExecutor } from '../../../entities/workflow/api/nodeExecutors'
import { t } from '../../../shared/i18n/t'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { formKey, formSaved, trackSaving, useKeptForm } from '../model/unsavedForms'
import { UnsavedNotice } from './UnsavedNotice'
import { errorMessage } from '../../../shared/lib/errorMessage'

const WEBHOOK = 'webhook.post'

interface WebhookForm { profileVersionId: string; operationId: string; idempotent: boolean }

/**
 * Sends the step's input to another system (docs/architecture/adr/ADR-084-webhook-executor.md). The node never takes a
 * URL: it names a POST operation of the project's HTTP profile, and the server's connector gateway sends it. When the
 * server has webhooks turned off, the reason is shown here before any run fails with it.
 */
export function WebhookExecutorSection({ processId, projectId }: { processId: string; projectId: string }) {
  const role = useProjectRole(projectId)
  const mayEdit = role === 'owner' || role === 'editor'
  const current = useProcessExecutor(processId)
  const descriptors = useNodeExecutors()
  const profiles = useHttpProfiles(projectId)
  const save = useSaveProcessExecutor(processId)
  const key = formKey(processId, 'webhook')
  const { form, restored, open, change, close } = useKeptForm<WebhookForm>(key)
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const executor = current.data
  const webhook = (descriptors.data ?? []).find((descriptor) => descriptor.executorId === WEBHOOK)
  const otherExecutor = executor?.executorId && executor.executorId !== WEBHOOK ? executor.executorId : null
  const enabledProfiles = (profiles.data ?? []).filter((profile) => profile.enabled)
  const chosenProfile = enabledProfiles.find((profile) => profile.profileVersionId === form?.profileVersionId)
  const postOperations = (chosenProfile?.operations ?? []).filter((operation) => operation.method === 'POST')
  const config = executor?.executorId === WEBHOOK ? executor.config ?? {} : null
  const boundProfile = (profiles.data ?? []).find((profile) => profile.profileVersionId === config?.profileVersionId)

  function edit() {
    setProblem(null); setSaved(null)
    open({
      profileVersionId: typeof config?.profileVersionId === 'string' ? config.profileVersionId : '',
      operationId: typeof config?.operationId === 'string' ? config.operationId : '',
      idempotent: config?.idempotent === true,
    })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form || !executor) return
    setProblem(null)
    if (!form.profileVersionId || !form.operationId) {
      setProblem(t('Choose an HTTP profile and one of its POST operations.'))
      return
    }
    try {
      await trackSaving(save.mutateAsync({ executorId: WEBHOOK, expectedVersion: executor.version,
        config: { profileVersionId: form.profileVersionId, operationId: form.operationId, idempotent: form.idempotent } }))
      formSaved(key, form); setSaved(t('Saved. Publish a revision to use the webhook in new runs.'))
    } catch (error) {
      setProblem(errorMessage(error, t('Could not save the webhook.')))
    }
  }

  async function remove() {
    if (!executor) return
    setProblem(null)
    try {
      await save.mutateAsync({ executorId: null, config: null, expectedVersion: executor.version })
      close(); setSaved(t('Webhook removed.'))
    } catch (error) {
      setProblem(errorMessage(error, t('Could not save the webhook.')))
    }
  }

  return <section aria-label={t('Webhook')} className="inspector__section ui-detail">
    <h4 className="ui-bar--flush">{t('Webhook')}</h4>
    <p className="ui-caption ui-dim8">
      {t('Sends this step\'s input to another system through an approved POST operation of the project\'s HTTP profile.')}
    </p>
    {webhook?.unavailableReason && <p role="note" aria-label={t('Webhook unavailable')}
      className="ws-webhook-notice">
      {translateServerMessage(webhook.unavailableReason)}
    </p>}
    {(current.isPending || profiles.isPending) && <p>{t('Loading...')}</p>}
    {current.isError && <p role="alert">{errorMessage(current.error, t('Could not load the node\'s executor.'))}</p>}
    {otherExecutor && <p>{t('This node runs through another executor ({executor}).', { executor: otherExecutor })}</p>}
    {!otherExecutor && executor && !form && <>
      <p>{config
        ? t('Sends with {operation} of {profile}{idempotent}.', {
          operation: String(config.operationId ?? ''),
          profile: boundProfile?.name ?? String(config.profileVersionId ?? ''),
          idempotent: config.idempotent === true ? ` · ${t('receiver is idempotent')}` : '' })
        : t('No webhook.')}</p>
      {mayEdit && <div className="ui-control-row">
        <button type="button" onClick={edit}>{config ? t('Change webhook') : t('Send a webhook')}</button>
        {config && <button type="button" onClick={() => { void remove() }} disabled={save.isPending}>{t('Remove webhook')}</button>}
      </div>}
    </>}
    {form && <form aria-label={t('Webhook settings')} onSubmit={submit} className="ui-grid">
      {restored && <UnsavedNotice onDiscard={() => { close(); setProblem(null) }} />}
      {enabledProfiles.length === 0 && <p>
        {t('This project has no enabled HTTP profile.')}{' '}
        <Link to={`/projects/${encodeURIComponent(projectId)}/settings`}>{t('Add one in project settings')}</Link>
      </p>}
      <label className="ui-field ui-field--shrink">{t('HTTP profile')}
        <select value={form.profileVersionId} onChange={(event) =>
          change((now) => ({ ...now, profileVersionId: event.target.value, operationId: '' }))}>
          <option value="">{t('Choose a profile')}</option>
          {enabledProfiles.map((profile) => <option key={profile.profileId} value={profile.profileVersionId}>
            {profile.name} · {profile.baseOrigin}</option>)}
        </select>
      </label>
      <label className="ui-field ui-field--shrink">{t('POST operation')}
        <select value={form.operationId} disabled={!chosenProfile} onChange={(event) =>
          change((now) => ({ ...now, operationId: event.target.value }))}>
          <option value="">{t('Choose an operation')}</option>
          {postOperations.map((operation) => <option key={operation.operationId} value={operation.operationId}>
            {operation.operationId} · {operation.relativePath}</option>)}
        </select>
      </label>
      <label className="ws-long-choice">
        <input type="checkbox" checked={form.idempotent} onChange={(event) => change((now) => ({ ...now, idempotent: event.target.checked }))} />
        <span>{t('The receiver ignores a repeated Idempotency-Key, so a call whose result is unknown may be sent again')}</span>
      </label>
      <div className="ui-flex-row">
        <button type="submit" disabled={save.isPending}>{t('Save webhook')}</button>
        <button type="button" onClick={() => { close(); setProblem(null) }}>{t('Cancel')}</button>
      </div>
    </form>}
    {problem && <p role="alert">{problem}</p>}
    {saved && !form && <p role="status">{saved}</p>}
  </section>
}
