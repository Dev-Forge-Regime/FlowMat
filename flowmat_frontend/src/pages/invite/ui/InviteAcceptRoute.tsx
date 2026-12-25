import { dateLocale } from '../../../shared/lib/dateLocale'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAcceptInviteMutation } from '../../../entities/project/api/useAcceptInviteMutation'
import { useInvitePreviewQuery } from '../../../entities/project/api/useInvitePreviewQuery'
import { tokenStorage } from '../../../entities/auth/api/useLoginMutation'
import { errorMessage as toErrorMessage } from '../../../shared/lib/errorMessage'
import { inviteBlockedReason } from '../model/inviteBlockedReason'
import { t, nameOf } from '../../../shared/i18n/t'

type Phase = 'idle' | 'accepting' | 'success' | 'error' | 'no-token' | 'not-logged-in'

export function InviteAcceptRoute() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token')
  const [phase, setPhase] = useState<Phase>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const acceptMutation = useAcceptInviteMutation()
  const previewQuery = useInvitePreviewQuery(token, phase === 'idle' || phase === 'accepting')
  const preview = previewQuery.data

  useEffect(() => {
    if (!token) {
      setPhase('no-token')
      return
    }
    if (!tokenStorage.getAccess()) {
      setPhase('not-logged-in')
      return
    }
    setPhase('idle')
  }, [token])

  async function handleAccept() {
    if (!token) return
    setPhase('accepting')
    try {
      await acceptMutation.mutateAsync(token)
      setPhase('success')
    } catch (err) {
      // Failures arrive as UiError objects, not Error instances.
      setErrorMessage(toErrorMessage(err, t('Failed to accept invitation.')))
      setPhase('error')
    }
  }

  if (phase === 'no-token') {
    return (
      <div className="auth-shell">
        <div className="auth-card auth-card--invite">
          <h2>{t('Invalid Link')}</h2>
          <p className="ui-dim">{t('This invitation link is missing a token.')}</p>
          <Link to="/" className="ui-accent">{t('Go to home')}</Link>
        </div>
      </div>
    )
  }

  if (phase === 'not-logged-in') {
    return (
      <div className="auth-shell">
        <div className="auth-card auth-card--invite">
          <h2>{t('Sign in to accept')}</h2>
          <p className="ui-dim">
            {t('You need to be signed in to accept this invitation. After logging in, come back to this link.')}
          </p>
          <Link to="/" className="ui-accent">{t('Go to login')}</Link>
        </div>
      </div>
    )
  }

  if (phase === 'success') {
    return (
      <div className="auth-shell">
        <div className="auth-card auth-card--invite">
          <h2>{t('Invitation accepted')}</h2>
          <p className="ui-dim">{t('You have joined the project successfully.')}</p>
          <Link to="/" className="ui-accent">{t('Go to home')}</Link>
        </div>
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="auth-shell">
        <div className="auth-card auth-card--invite">
          <h2>{t('Could not accept')}</h2>
          <p className="ui-danger auth-error">{errorMessage}</p>
          <Link to="/" className="ui-accent">{t('Go to home')}</Link>
        </div>
      </div>
    )
  }

  const blockedReason = inviteBlockedReason(preview)
  const canAccept = Boolean(preview) && !blockedReason && phase !== 'accepting'

  return (
    <div className="auth-shell">
      <div className="auth-card auth-card--invite">
        <h2>{t('Project Invitation')}</h2>
        {previewQuery.isLoading && <p className="ui-dim">{t('Loading invitation…')}</p>}
        {previewQuery.isError && (
          <p className="ui-danger auth-error">
            {toErrorMessage(previewQuery.error, t('This invitation could not be found.'))}
          </p>
        )}
        {preview && (
          <dl className="auth-facts">
            <dt>{t('Project')}</dt>
            <dd className="ui-strong">{preview.projectName}</dd>
            <dt>{t('Role')}</dt>
            <dd>{nameOf('role', preview.projectRole)}</dd>
            <dt>{t('Invited by')}</dt>
            <dd>{preview.inviterName ?? t('Unknown')}</dd>
            {preview.expiredAt && (
              <>
                <dt>{t('Expires')}</dt>
                <dd>{new Date(preview.expiredAt).toLocaleString(dateLocale())}</dd>
              </>
            )}
          </dl>
        )}
        {blockedReason && <p className="ui-warning ui-small ui-flush">{blockedReason}</p>}
        <button
          type="button"
          onClick={() => void handleAccept()}
          disabled={!canAccept}
          data-act="accept-invite"
          style={{ cursor: canAccept ? 'pointer' : 'not-allowed', opacity: canAccept ? 1 : 0.5 }}
        >
          {phase === 'accepting' ? t('Accepting…') : t('Accept Invitation')}
        </button>
        <Link to="/" className="auth-quiet-link">{t('Cancel')}</Link>
      </div>
    </div>
  )
}
