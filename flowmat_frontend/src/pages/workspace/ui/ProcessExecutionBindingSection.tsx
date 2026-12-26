import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useHttpBinding, useHttpProfiles, useHttpProfileVersions, useJsonMappingPreview, usePinnedHttpProfileVersion, useSaveHttpBinding } from '../../../entities/connector/api/useHttpConnectors'
import { bindingBody, type BindingForm } from '../../../entities/connector/model/connectorForms'
import { useProjectRole } from '../../../entities/project/api/useProjectRole'
import type { CanvasPortViewModel } from '../../../entities/workflow/model/types'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { forgetForm, formKey, formSaved, trackSaving, useKeptForm } from '../model/unsavedForms'
import { UnsavedNotice } from './UnsavedNotice'
import { t } from '../../../shared/i18n/t'

/** The binding as typed. `profileId` null follows the pinned parent; an explicit choice (also blank) survives late reads. */
interface HttpDraft { binding: BindingForm; profileId: string | null }

/** The mapping forms as typed, the same in every language. */
const MAPPING_FORMS = { copy: '{"from":"/path"}', fixed: '{"literal":value}', object: '{"object":{"field":mapping}}' }

export function ProcessExecutionBindingSection({ processId, projectId, outputs }: {
  processId: string; projectId: string; outputs: CanvasPortViewModel[]
}) {
  const role = useProjectRole(projectId)
  const mayEdit = role === 'owner' || role === 'editor'
  const query = useHttpBinding(processId)
  const profiles = useHttpProfiles(projectId)
  const save = useSaveHttpBinding(processId)
  const preview = useJsonMappingPreview(projectId)
  const key = formKey(processId, 'http')
  const { form: draft, restored, open, change, close } = useKeptForm<HttpDraft>(key)
  const form = draft?.binding ?? null
  const profileId = draft?.profileId ?? null
  // Real data may be pasted here to try a mapping, so it is not kept for later.
  const [source, setSource] = useState('{}')
  const [previewResult, setPreviewResult] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [readRefusal, setReadRefusal] = useState<string | null>(null)
  const [recovering, setRecovering] = useState(false)
  const editGeneration = useRef(0)
  const binding = query.data
  const profileOptions = (profiles.data ?? []).filter((profile) => profile.enabled)
  const pinned = usePinnedHttpProfileVersion(projectId, form?.profileVersionId ?? '')
  const pinnedVersion = pinned.data?.profileVersionId === form?.profileVersionId ? pinned.data : undefined
  const selectedProfileId = profileId ?? (profileOptions.find((profile) => profile.profileVersionId === form?.profileVersionId)?.profileId
    ?? pinnedVersion?.profileId ?? '')
  const selectedProfile = (profiles.data ?? []).find((profile) => profile.profileId === selectedProfileId)
  const history = useHttpProfileVersions(projectId, selectedProfile?.enabled ? selectedProfileId : '')
  const historyVersions = (history.data ?? []).filter((version) => version.profileId === selectedProfileId)
  const selectedMetadata = pinnedVersion?.profileId === selectedProfileId ? pinnedVersion : undefined
  const versionOptions = selectedMetadata && !historyVersions.some((version) => version.profileVersionId === selectedMetadata.profileVersionId)
    ? [...historyVersions, selectedMetadata] : historyVersions
  const selectedVersion = versionOptions.find((version) => version.profileVersionId === form?.profileVersionId)
  const operations = selectedVersion?.operations ?? []
  const locked = save.isPending || preview.isPending
  const refusedRead = [query, profiles].find((read) => [401, 403, 404].includes(errorStatus(read.error) ?? 0))
    ?? [pinned, history].find((read) => [401, 403].includes(errorStatus(read.error) ?? 0))
  const accessDenied = readRefusal !== null || Boolean(refusedRead)
  const refusalMessage = refusedRead ? errorMessage(refusedRead.error, t('HTTP binding access is unavailable.')) : readRefusal

  useEffect(() => {
    if (!refusalMessage) return
    editGeneration.current += 1
    setReadRefusal(refusalMessage)
    setSource('{}'); setPreviewResult(null); setProblem(null); setSaved(false)
  }, [refusalMessage])

  useEffect(() => () => { editGeneration.current += 1 }, [])

  // Whoever may no longer read the binding does not get back what was typed over it.
  useEffect(() => {
    if (accessDenied) return () => forgetForm(key)
  }, [accessDenied, key])

  async function refreshAccess() {
    if (save.isPending || recovering) return
    setRecovering(true)
    try {
      // Keep the hidden editor's query keys until every refused read has been checked again.
      const reads = await Promise.all([
        query.refetch().then((read) => ({ read, optional: false })),
        profiles.refetch().then((read) => ({ read, optional: false })),
        ...(form?.profileVersionId ? [pinned.refetch().then((read) => ({ read, optional: true }))] : []),
        ...(selectedProfile?.enabled ? [history.refetch().then((read) => ({ read, optional: true }))] : []),
      ])
      const failed = reads.find(({ read, optional }) => read.isError && !(optional && errorStatus(read.error) === 404))
      if (failed) {
        setReadRefusal(errorMessage(failed.read.error, t('Could not refresh HTTP binding access.')))
        return
      }
      editGeneration.current += 1
      close(); setSource('{}'); setPreviewResult(null)
      setProblem(null); setSaved(false); setReadRefusal(null)
    } finally { setRecovering(false) }
  }
  const set = (patch: Partial<BindingForm>) => {
    change((current) => ({ ...current, binding: { ...current.binding, ...patch } }))
    setPreviewResult(null)
  }

  const chooseProfile = (id: string) => change((current) => ({ ...current, profileId: id }))

  function edit() {
    if (!binding || accessDenied) return
    editGeneration.current += 1
    open({ profileId: null, binding: { profileVersionId: binding.profileVersionId ?? '', operationId: binding.operationId ?? '',
      outputPortId: binding.outputPortId ?? '', requestMapping: binding.requestMappingJson ?? '{"from":""}',
      responseMapping: binding.responseMappingJson ?? '{"from":""}', expectedVersion: binding.version } })
    setProblem(null); setSaved(false); setPreviewResult(null)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form || locked || accessDenied) return
    const generation = editGeneration.current
    setProblem(null)
    try {
      if (!form.profileVersionId || !form.operationId || !form.outputPortId) throw new Error(t('Select a profile revision, operation and output port.'))
      if (!selectedProfile?.enabled || !selectedVersion || !operations.some((operation) => operation.operationId === form.operationId)) {
        throw new Error(t('Select an enabled profile revision and one of its approved operations.'))
      }
      const now = await trackSaving(save.mutateAsync(bindingBody(form)))
      formSaved<HttpDraft>(key, draft!, (typed) => ({ ...typed, binding: { ...typed.binding, expectedVersion: now.version } }))
      if (generation !== editGeneration.current) return
      setSaved(true)
    } catch (error) {
      if (generation === editGeneration.current) setProblem(errorMessage(error, t('Could not save the HTTP binding.')))
    }
  }

  async function showPreview(kind: 'request' | 'response') {
    if (!form || locked || accessDenied) return
    const generation = editGeneration.current
    setProblem(null); setPreviewResult(null)
    try {
      const result = await preview.mutateAsync({ source, mapping: kind === 'request' ? form.requestMapping : form.responseMapping })
      if (generation !== editGeneration.current) return
      setPreviewResult(result.resultJson ?? t('Exact preview JSON is unavailable. Reload after updating the server.'))
    } catch (error) {
      if (generation === editGeneration.current) setProblem(errorMessage(error, t('Could not preview the mapping.')))
    }
  }

  return <section aria-label={t('HTTP execution binding')} className="inspector__section ui-detail">
    <h4 className="ui-bar--flush">{t('HTTP execution')}</h4>
    {query.isPending && <p>{t('Loading HTTP binding...')}</p>}
    {!accessDenied && query.isError && <p role="alert">{errorMessage(query.error, t('Could not load the HTTP binding.'))}</p>}
    {accessDenied && <>
      <p role="alert">{refusalMessage}</p>
      <button type="button" disabled={save.isPending || recovering} onClick={() => { void refreshAccess() }}>{t('Refresh HTTP binding')}</button>
    </>}
    {!accessDenied && binding && !form && <>
      <p>{binding.profileVersionId ? t('Operation {operationId} · profile revision {profileVersionId}', { operationId: binding.operationId ?? '', profileVersionId: binding.profileVersionId }) : t('No HTTP operation bound.')}</p>
      {mayEdit && <button type="button" onClick={edit}>{t('Edit HTTP binding')}</button>}
      {!mayEdit && <p>{t('Editors and the project owner can change this binding.')}</p>}
    </>}
    {!accessDenied && saved && !form && <p role="status">{t('Saved. Publish a revision to use this binding in new runs.')}</p>}
    {!accessDenied && form && mayEdit && <form aria-label={t('Edit HTTP binding')} onSubmit={submit}>
      <fieldset disabled={locked} className="ws-binding-form">
        {restored && <UnsavedNotice onDiscard={() => { close(); setProblem(null); setPreviewResult(null) }} />}
        <legend>{t('Bind an approved HTTP operation')}</legend>
        <label className="ui-field ui-field--shrink">{t('HTTP profile')}<select value={selectedProfileId} onChange={(event) => {
          chooseProfile(event.target.value)
          set({ profileVersionId: '', operationId: '' })
        }}><option value="">{form.profileVersionId ? t('Keep pinned revision or choose a profile') : t('Choose a profile')}</option>
          {selectedProfileId && !profileOptions.some((profile) => profile.profileId === selectedProfileId)
            && <option value={selectedProfileId} disabled>{selectedProfile?.name ?? t('Pinned profile')} {t('(disabled or removed)')}</option>}
          {profileOptions.map((profile) => <option key={profile.profileId} value={profile.profileId}>{profile.name}</option>)}
        </select></label>
        {profiles.isPending && <p>{t('Loading HTTP profiles...')}</p>}
        {profiles.isError && <p role="alert">{errorMessage(profiles.error, t('Could not load profiles.'))}</p>}
        {selectedProfileId && !selectedProfile?.enabled && !profiles.isPending && !profiles.isError
          && <p>{t('This profile is disabled or removed. Choose an enabled profile or clear the binding.')}</p>}
        <Link to={`/projects/${encodeURIComponent(projectId)}/settings`}>{t('Manage HTTP profiles')}</Link>
        <label className="ui-field ui-field--shrink">{t('Profile revision')}<select value={form.profileVersionId} onChange={(event) => {
          chooseProfile(selectedProfileId)
          set({ profileVersionId: event.target.value, operationId: '' })
        }}><option value="">{t('Choose a revision')}</option>
          {form.profileVersionId && !selectedVersion && <option value={form.profileVersionId}>{t('Pinned {id}', { id: form.profileVersionId })}</option>}
          {versionOptions.map((version) => <option key={version.profileVersionId} value={version.profileVersionId}>
            {t('Revision {revision}', { revision: version.revision })} · {version.baseOrigin}
          </option>)}
        </select></label>
        {selectedProfile?.enabled && history.isPending && <p>{t('Loading profile revisions...')}</p>}
        {history.isError && <p role="alert">{errorMessage(history.error, t('Could not load profile revisions.'))}</p>}
        {form.profileVersionId && !selectedVersion && pinned.isPending && <p>{t('Loading pinned profile revision...')}</p>}
        {form.profileVersionId && !selectedVersion && pinned.isError && <>
          <p role="alert">{errorMessage(pinned.error, t('Could not load the pinned profile revision.'))}</p>
          <button type="button" onClick={() => { void pinned.refetch() }}>{t('Retry pinned revision')}</button>
        </>}
        <label className="ui-field ui-field--shrink">{t('Approved operation')}<select value={form.operationId} onChange={(event) => set({ operationId: event.target.value })}>
          <option value="">{t('Choose an operation')}</option>
          {form.operationId && !operations.some((operation) => operation.operationId === form.operationId)
            && <option value={form.operationId}>{form.operationId} {t('(pinned)')}</option>}
          {operations.map((operation) => <option key={operation.operationId} value={operation.operationId}>
            {operation.operationId} · {operation.method} {operation.relativePath}
          </option>)}
        </select></label>
        <label className="ui-field ui-field--shrink">{t('Result output port')}<select value={form.outputPortId} onChange={(event) => set({ outputPortId: event.target.value })}>
          <option value="">{t('Choose an output port')}</option>
          {outputs.map((port) => <option key={port.processIoId} value={port.processIoId}>{port.name}</option>)}
        </select></label>
        {outputs.length === 0 && <p>{t('Add an output port before saving an HTTP binding.')}</p>}
        <label className="ui-field ui-field--shrink">{t('Request mapping (JSON)')}<textarea rows={5} spellCheck={false} value={form.requestMapping}
          onChange={(event) => set({ requestMapping: event.target.value })} /></label>
        <label className="ui-field ui-field--shrink">{t('Response mapping (JSON)')}<textarea rows={5} spellCheck={false} value={form.responseMapping}
          onChange={(event) => set({ responseMapping: event.target.value })} /></label>
        <small>{t('Use {copy} to copy a value, {fixed} for a fixed value, or {object} to build an object.', MAPPING_FORMS)}
          {' '}{t('An empty path copies the whole source. Preview only transforms JSON and sends no external HTTP request.')}</small>
        <label className="ui-field ui-field--shrink">{t('Preview source (JSON)')}<textarea rows={4} spellCheck={false} value={source}
          onChange={(event) => { setSource(event.target.value); setPreviewResult(null) }} /></label>
        <div className="ui-control-row">
          <button type="button" onClick={() => { void showPreview('request') }}>{t('Preview request mapping')}</button>
          <button type="button" onClick={() => { void showPreview('response') }}>{t('Preview response mapping')}</button>
        </div>
        <div className="ui-control-row">
          <button type="submit" disabled={!selectedProfile?.enabled || !selectedVersion
            || !operations.some((operation) => operation.operationId === form.operationId)}>{save.isPending ? t('Saving...') : t('Save HTTP binding')}</button>
          <button type="button" onClick={() => { close(); setProblem(null); setPreviewResult(null) }}>{t('Cancel HTTP edit')}</button>
          {binding?.profileVersionId && <button type="button" onClick={async () => {
            if (locked || accessDenied) return
            const generation = editGeneration.current
            setProblem(null)
            try {
              await save.mutateAsync(bindingBody(null, form.expectedVersion))
              if (generation === editGeneration.current) { close(); setSaved(true) }
            } catch (error) {
              if (generation === editGeneration.current) setProblem(errorMessage(error, t('Could not clear the HTTP binding.')))
            }
          }}>{t('Clear HTTP binding')}</button>}
        </div>
      </fieldset>
    </form>}
    {!accessDenied && mayEdit && previewResult !== null && <pre aria-label={t('Mapping preview result')} className="ui-preserve ui-long-text">{previewResult}</pre>}
    {!accessDenied && problem && <p role="alert">{problem}</p>}
    <p className="inspector-hint">{t('External requests require an actual graph run and an explicit action by the project owner.')}</p>
  </section>
}
