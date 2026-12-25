import { useHttpProfileReadiness } from '../../../entities/connector/api/useHttpProfileReadiness'
import { t } from '../../../shared/i18n/t'

export function HTTPProfileReadinessCheck({ projectId, profileVersionId, profileName, disabled }: {
  projectId: string; profileVersionId: string; profileName: string; disabled: boolean
}) {
  const check = useHttpProfileReadiness(projectId, profileVersionId)
  const result = check.isSuccess ? check.data : undefined
  const sameVersion = result?.profileVersionId === profileVersionId
  const valid = sameVersion && typeof result?.configurationReady === 'boolean' && Array.isArray(result.blockers)
    && result.credentialValuesChecked === false && result.connectionTested === false
  const ready = valid && result.configurationReady && result.blockers.length === 0
  const messages = valid ? [...new Set(result.blockers.map(blockerMessage))] : []
  return <section aria-label={t('Execution configuration for {profileName}', { profileName })} className="ui-stack--snug ui-field--shrink">
    <button type="button" disabled={disabled || check.isPending} onClick={() => { check.mutate() }}>
      {check.isPending ? t('Checking execution configuration...') : t('Check execution configuration')}
    </button>
    <small>{t('Credential values have not been checked, and no connection has been tested. This check does not send an HTTP request.')}</small>
    {check.isError && <p role="alert">{t('Could not check execution configuration. Try again.')}</p>}
    {result && !sameVersion && <p role="alert">{t('The profile changed while checking. Check the current revision again.')}</p>}
    {result && sameVersion && !valid && <p role="alert">{t('Execution configuration could not be verified. Check again.')}</p>}
    {ready && <p role="status">{t('Configuration ready')}</p>}
    {valid && !ready && <div>
      <p role="status">{t('Configuration is not ready.')}</p>
      {messages.length ? <ul className="ui-flush ui-numbered">{messages.map((message) => <li key={message}>{message}</li>)}</ul>
        : <p>{t('Execution configuration could not be verified. Check again.')}</p>}
    </div>}
  </section>
}

function blockerMessage(code: unknown): string {
  switch (code) {
    case 'CONNECTOR_DISABLED': return t('HTTP execution is disabled in the server configuration.')
    case 'PROFILE_RETIRED': return t('This profile has been removed. Its revisions cannot send new requests.')
    case 'PROFILE_DISABLED': return t('This profile is disabled.')
    case 'TARGET_POLICY_REJECTED': return t('The destination does not meet the approved server target policy.')
    case 'CREDENTIAL_CONFIGURATION_UNAVAILABLE': return t('The registered credential configuration is unavailable for this project.')
    default: return t('An execution configuration requirement could not be verified.')
  }
}
