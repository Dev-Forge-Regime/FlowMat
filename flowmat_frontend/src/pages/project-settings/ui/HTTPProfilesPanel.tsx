import { useEffect, useState, type FormEvent } from 'react'
import { useIsProjectOwner } from '../../../entities/project/api/useIsProjectOwner'
import { useHttpProfiles, useHttpProfileMutations, useHttpProfileVersions } from '../../../entities/connector/api/useHttpConnectors'
import { emptyProfileForm, profileForm, profileBody, type ProfileForm } from '../../../entities/connector/model/connectorForms'
import { compareHttpProfileVersions, defaultHttpProfileComparison } from '../../../entities/connector/model/httpProfileHistory'
import type { HttpOperation, HttpProfileVersion } from '../../../entities/connector/model/types'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { HTTPProfileReadinessCheck } from './HTTPProfileReadinessCheck'
import { t } from '../../../shared/i18n/t'

const field = { display: 'grid', gap: 4 } as const

export function HTTPProfilesPanel({ projectId }: { projectId: string }) {
  const owner = useIsProjectOwner(projectId)
  const query = useHttpProfiles(projectId)
  const { save, status, remove } = useHttpProfileMutations(projectId)
  const [form, setForm] = useState<ProfileForm | null>(null)
  const [historyId, setHistoryId] = useState('')
  const history = useHttpProfileVersions(projectId, historyId)
  const [problem, setProblem] = useState<string | null>(null)
  const accessDenied = [401, 403, 404].includes(errorStatus(query.error) ?? 0)
    || [401, 403].includes(errorStatus(history.error) ?? 0)
  const historyUnavailable = errorStatus(history.error) === 404
  const profiles = !accessDenied && Array.isArray(query.data) ? query.data : []
  const pending = save.isPending || status.isPending || remove.isPending
  const set = (patch: Partial<ProfileForm>) => setForm((current) => current ? { ...current, ...patch } : null)

  useEffect(() => {
    if (accessDenied) {
      setForm(null)
      setProblem(null)
    }
  }, [accessDenied])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form || pending || accessDenied) return
    setProblem(null)
    try {
      await save.mutateAsync({ profileId: form.profileId, body: profileBody(form) })
      setForm(null)
    } catch (error) { setProblem(errorMessage(error, t('Could not save the HTTP profile.'))) }
  }

  return <section aria-label={t('HTTP profiles')} style={{ border: '1px solid var(--border)', borderRadius: 16, padding: 24,
    display: 'grid', gap: 12, minWidth: 0 }}>
    <h2 style={{ margin: 0 }}>{t('HTTP profiles')}</h2>
    <p style={{ margin: 0 }}>Choose approved destinations and operations for workflow steps. Profile edits create a new revision;
      published workflows keep the revision they selected.</p>
    {!accessDenied && (owner ? <button type="button" disabled={pending || Boolean(form)} onClick={() => {
      setForm(emptyProfileForm()); setProblem(null)
    }}>{t('Add HTTP profile')}</button> : <p>{t('Only the project owner can create or change profiles.')}</p>)}
    {query.isPending && <p>{t('Loading HTTP profiles...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load HTTP profiles.'))}</p>}
    {accessDenied && <>
      {!query.isError && <p role="alert">{errorMessage(history.error, t('Could not load HTTP profile revisions.'))}</p>}
      <button type="button" disabled={query.isFetching || history.isFetching || pending} onClick={() => {
        void Promise.all([query.refetch(), ...(historyId ? [history.refetch()] : [])])
      }}>{t('Refresh HTTP profiles')}</button>
    </>}
    {!query.isPending && !query.isError && profiles.length === 0 && <p>{t('No HTTP profiles yet.')}</p>}
    {profiles.map((profile) => <article key={profile.profileId} style={{ borderTop: '1px solid var(--border)', paddingTop: 12,
      display: 'grid', gap: 6, minWidth: 0 }}>
      <strong>{profile.name}</strong>
      <span>{profile.enabled ? t('Enabled') : t('Disabled')} · {t('revision {revision}', { revision: profile.currentRevision })}</span>
      <span style={{ overflowWrap: 'anywhere' }}>{profile.baseOrigin}</span>
      <span>{t('Credential alias: {alias}', { alias: profile.credentialAlias ?? t('none') })}</span>
      <ul style={{ margin: 0, paddingLeft: 20 }}>{profile.operations.map((operation) => <li key={operation.operationId}
        style={{ overflowWrap: 'anywhere' }}>{operation.operationId}: {operation.method} {operation.relativePath}
        {' · '}{t('accepts {statuses}', { statuses: operation.successStatuses.join(', ') })}</li>)}</ul>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" onClick={() => setHistoryId(historyId === profile.profileId ? '' : profile.profileId)}>
          {t(historyId === profile.profileId ? 'Hide revisions for {name}' : 'View revisions for {name}', { name: profile.name })}
        </button>
        {owner && <>
          <button type="button" disabled={pending || Boolean(form)} onClick={() => {
            setForm(profileForm(profile)); setProblem(null)
          }}>{t('Edit {name}', { name: profile.name })}</button>
          <button type="button" disabled={pending || Boolean(form)} onClick={async () => {
            setProblem(null)
            try { await status.mutateAsync({ profileId: profile.profileId, expectedVersion: profile.version, enabled: !profile.enabled }) }
            catch (error) { setProblem(errorMessage(error, t('Could not change the HTTP profile status.'))) }
          }}>{t(profile.enabled ? 'Disable {name}' : 'Enable {name}', { name: profile.name })}</button>
          <button type="button" disabled={pending || Boolean(form)} onClick={async () => {
            if (!window.confirm(t('Remove {name}? New HTTP requests using any of its revisions will be blocked.', { name: profile.name }))) return
            setProblem(null)
            try { await remove.mutateAsync({ profileId: profile.profileId, expectedVersion: profile.version }) }
            catch (error) { setProblem(errorMessage(error, t('Could not remove the HTTP profile.'))) }
          }}>{t('Remove {name}', { name: profile.name })}</button>
        </>}
      </div>
      {owner && <HTTPProfileReadinessCheck key={JSON.stringify([projectId, profile.profileVersionId, profile.version, profile.enabled, pending])}
        projectId={projectId} profileVersionId={profile.profileVersionId} profileName={profile.name} disabled={pending} />}
      {historyId === profile.profileId && <div aria-label={t('Revisions for {name}', { name: profile.name })}>
        {history.isPending && <p>{t('Loading revisions...')}</p>}
        {history.isError && <p role="alert">{errorMessage(history.error, t('Could not load revisions.'))}</p>}
        {!historyUnavailable && history.data && <ProfileRevisionComparison key={profile.profileId}
          profileId={profile.profileId} currentVersionId={profile.profileVersionId} versions={history.data} />}
      </div>}
    </article>)}
    {form && owner && !accessDenied && <form aria-label={t('Edit HTTP profile')} onSubmit={submit}>
      <fieldset disabled={pending} style={{ display: 'grid', gap: 10, minWidth: 0, margin: 0, padding: 0, border: 0 }}>
        <legend>{form.profileId ? t('Edit profile') : t('New profile')}</legend>
        <label style={field}>{t('Profile name')}<input required maxLength={120} value={form.name} onChange={(event) => set({ name: event.target.value })} /></label>
        <label style={field}>{t('Base origin')}<input required type="url" placeholder="https://api.example.com" value={form.baseOrigin}
          onChange={(event) => set({ baseOrigin: event.target.value })} /></label>
        <small>{t('The origin must be approved in the server configuration. Use a scheme and host, without a path or query.')}</small>
        <label style={field}>{t('Registered credential alias')}<input maxLength={100} value={form.credentialAlias}
          onChange={(event) => set({ credentialAlias: event.target.value })} /></label>
        <small>{t('Use an alias registered for this project by the server administrator. Leave empty for no authentication. Do not enter a password or token.')}</small>
        <label><input type="checkbox" checked={form.enabled} onChange={(event) => set({ enabled: event.target.checked })} /> {t('Enabled')}</label>
        <label style={field}>{t('Approved operations (JSON)')}<textarea rows={7} spellCheck={false} value={form.operations}
          onChange={(event) => set({ operations: event.target.value })} style={{ width: '100%', boxSizing: 'border-box' }} /></label>
        <small>{t('Each operation needs operationId, method, relativePath and successStatuses (200–299). Paths are fixed and cannot contain a query.')}</small>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit">{save.isPending ? t('Saving...') : t('Save profile')}</button>
          <button type="button" onClick={() => { setForm(null); setProblem(null) }}>{t('Cancel profile edit')}</button>
        </div>
      </fieldset>
    </form>}
    {!accessDenied && problem && <p role="alert">{problem}</p>}
    <small>{t('Disabling a profile blocks new requests from all of its revisions. It cannot undo a request already sent.')}</small>
  </section>
}

function ProfileRevisionComparison({ profileId, currentVersionId, versions }: {
  profileId: string; currentVersionId: string; versions: HttpProfileVersion[]
}) {
  const ordered = versions.filter((version) => version.profileId === profileId).sort((a, b) => b.revision - a.revision)
  const [selection, setSelection] = useState(() => defaultHttpProfileComparison(ordered, currentVersionId))
  const from = ordered.find((version) => version.profileVersionId === selection.fromVersionId)
  const to = ordered.find((version) => version.profileVersionId === selection.toVersionId)
  const comparison = from && to ? compareHttpProfileVersions(from, to) : null
  const labels = { baseOrigin: t('Base origin'), credentialAlias: t('Credential alias') }
  const operationLabels = { method: t('Method'), relativePath: t('Path'), successStatuses: t('Accepted statuses') }
  return <section aria-label={t('Revision comparison')} style={{ display: 'grid', gap: 10, minWidth: 0 }}>
    <h3 style={{ margin: 0 }}>{t('Compare revisions')}</h3>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, minWidth: 0 }}>
      {(['fromVersionId', 'toVersionId'] as const).map((side) => <label key={side} style={{ ...field, flex: '1 1 140px', minWidth: 0 }}>
        {side === 'fromVersionId' ? t('From revision') : t('To revision')}
        <select value={selection[side]} style={{ minWidth: 0, width: '100%' }} aria-invalid={Boolean(selection[side]
          && !ordered.some((version) => version.profileVersionId === selection[side]))}
          onChange={(event) => setSelection((current) => ({ ...current, [side]: event.target.value }))}>
          <option value="">{t('Choose a revision')}</option>
          {selection[side] && !ordered.some((version) => version.profileVersionId === selection[side])
            && <option value={selection[side]}>{t('Selected revision unavailable')}</option>}
          {ordered.map((version) => <option key={version.profileVersionId} value={version.profileVersionId}>{t('Revision {revision}', { revision: version.revision })}</option>)}
        </select>
      </label>)}
    </div>
    {!comparison && <p role="status">{t('Choose two available revisions to compare. A previous selection may no longer be in the loaded history.')}</p>}
    {comparison && <div style={{ display: 'grid', gap: 10, minWidth: 0 }}>
      <strong>{t('Revision {from} → revision {to}', { from: from!.revision, to: to!.revision })}</strong>
      {!comparison.fields.length && !comparison.operations.length
        && <p role="status">{t('No configuration changes between these revisions.')}</p>}
      {comparison.fields.map((change) => <div key={change.field} style={{ display: 'grid', gap: 4, overflowWrap: 'anywhere', minWidth: 0 }}>
        <strong>{labels[change.field]}</strong>
        <span>Before: {change.before ?? 'none'}</span>
        <span>After: {change.after ?? 'none'}</span>
      </div>)}
      {comparison.operations.map((change) => <article key={change.operationId} aria-label={t('Operation {operationId} {kind}', { operationId: change.operationId, kind: change.kind })}
        style={{ borderTop: '1px solid var(--border)', paddingTop: 8, display: 'grid', gap: 4, overflowWrap: 'anywhere', minWidth: 0 }}>
        <strong>{change.operationId}: {change.kind === 'added' ? t('Added') : change.kind === 'removed' ? t('Removed') : t('Changed')}</strong>
        {change.kind === 'changed' ? change.changedFields.map((name) => <div key={name} style={{ display: 'grid', gap: 2 }}>
          <strong>{operationLabels[name]}</strong>
          <span>Before: {operationValue(change.before!, name)}</span>
          <span>After: {operationValue(change.after!, name)}</span>
        </div>) : <span>{change.kind === 'added' ? t('After') : t('Before')}: {operationSummary((change.after ?? change.before)!)}</span>}
      </article>)}
    </div>}
    <small>{t('These are saved configuration revisions. Credential aliases are references, not credential values. Comparing does not change a profile or a published workflow.')}</small>
  </section>
}

function operationValue(operation: HttpOperation, fieldName: 'method' | 'relativePath' | 'successStatuses') {
  return fieldName === 'successStatuses' ? operation.successStatuses.join(', ') : operation[fieldName]
}

function operationSummary(operation: HttpOperation) {
  return `${operation.method} ${operation.relativePath} · ${t('accepts {statuses}', { statuses: operation.successStatuses.join(', ') })}`
}
