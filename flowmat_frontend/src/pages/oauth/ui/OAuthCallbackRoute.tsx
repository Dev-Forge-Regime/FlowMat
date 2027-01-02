import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import { tokenStorage } from '../../../entities/auth/lib/authSession'
import { t } from '../../../shared/i18n/t'
import { RETURN_PARAM, takeReturnPath } from '../../../shared/lib/returnPath'

type ExchangeResultType = 'login' | 'signup_required'

interface OAuthExchangeResponse {
  resultType: ExchangeResultType
  accessToken: string | null
  signupToken: string | null
  provider: string | null
  deviceId: string | null
  additionalInfoRequired: boolean
}

interface TokenResponse {
  accessToken: string
  refreshToken: string | null
  deviceId: string | null
  additionalInfoRequired: boolean
}

type Phase = 'exchanging' | 'signup' | 'redirecting' | 'error'

async function exchangeOAuthCode(code: string): Promise<OAuthExchangeResponse> {
  const envelope = await httpClient.post<ApiEnvelope<OAuthExchangeResponse>>('/auth/oauth2/exchange', { code })
  return unwrapApiResponse(envelope)
}

async function completeOAuthSignup(
  provider: string,
  payload: {
    signupToken: string
    userId: string
    userName: string
    userNickname: string
    userTel: string
    userBirth: string | null
    password: string
  }
): Promise<TokenResponse> {
  const envelope = await httpClient.post<ApiEnvelope<TokenResponse>>(`/auth/oauth2/${provider}/complete`, payload)
  return unwrapApiResponse(envelope)
}

/** The home, carrying the return path the sign-in screen kept; the home goes on from there. */
function homeAfterSignIn(): string {
  const path = takeReturnPath()
  return path ? `/?${RETURN_PARAM}=${encodeURIComponent(path)}` : '/'
}

export function OAuthCallbackRoute() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [phase, setPhase] = useState<Phase>('exchanging')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [provider, setProvider] = useState<'google' | 'kakao' | null>(null)
  const [signupToken, setSignupToken] = useState<string | null>(null)
  const [userId, setUserId] = useState('')
  const [userName, setUserName] = useState('')
  const [userNickname, setUserNickname] = useState('')
  const [userTel, setUserTel] = useState('')
  const [userBirth, setUserBirth] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const code = searchParams.get('code')
  const oauthError = searchParams.get('error')
  const oauthReason = searchParams.get('reason')

  const normalizedProvider = useMemo(() => {
    if (provider === 'google' || provider === 'kakao') return provider
    return null
  }, [provider])

  useEffect(() => {
    if (oauthError) {
      setErrorMessage(oauthReason || t('OAuth login failed.'))
      setPhase('error')
      return
    }

    if (!code) {
      setErrorMessage(t('OAuth callback code is missing.'))
      setPhase('error')
      return
    }

    let cancelled = false

    void exchangeOAuthCode(code)
      .then((result) => {
        if (cancelled) return

        if (result.resultType === 'login' && result.accessToken) {
          tokenStorage.setAccessToken(result.accessToken, { cookieBacked: true })
          setPhase('redirecting')
          navigate(homeAfterSignIn(), { replace: true })
          return
        }

        if (result.resultType === 'signup_required' && result.signupToken && result.provider) {
          const nextProvider = result.provider.toLowerCase()
          if (nextProvider !== 'google' && nextProvider !== 'kakao') {
            setErrorMessage(t('Unsupported OAuth provider: {provider}', { provider: result.provider }))
            setPhase('error')
            return
          }
          setProvider(nextProvider)
          setSignupToken(result.signupToken)
          setPhase('signup')
          return
        }

        setErrorMessage(t('OAuth exchange response was incomplete.'))
        setPhase('error')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setErrorMessage(error instanceof Error ? error.message : t('OAuth exchange failed.'))
        setPhase('error')
      })

    return () => {
      cancelled = true
    }
  }, [code, navigate, oauthError, oauthReason])

  async function handleSignupSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!signupToken || !normalizedProvider) return

    setSubmitting(true)
    setErrorMessage(null)
    try {
      const response = await completeOAuthSignup(normalizedProvider, {
        signupToken,
        userId,
        userName,
        userNickname,
        userTel,
        userBirth: userBirth || null,
        password,
      })
      tokenStorage.setAccessToken(response.accessToken, { cookieBacked: true })
      setPhase('redirecting')
      navigate(homeAfterSignIn(), { replace: true })
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t('OAuth sign-up completion failed.'))
    } finally {
      setSubmitting(false)
    }
  }

  if (phase === 'exchanging' || phase === 'redirecting') {
    return (
      <div className="auth-shell auth-shell--padded">
        <div className="auth-card auth-card--account">
          <h2 className="ui-flush">{t('Completing OAuth Sign-In')}</h2>
          <p className="ui-flush ui-dim">
            {phase === 'redirecting' ? t('Redirecting to FlowMat...') : t('Exchanging the OAuth callback with the server...')}
          </p>
        </div>
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="auth-shell auth-shell--padded">
        <div className="auth-card auth-card--account">
          <h2 className="ui-flush">{t('OAuth Sign-In Failed')}</h2>
          <p className="ui-flush ui-danger">{errorMessage}</p>
          <Link to="/" className="ui-accent">{t('Back to home')}</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="auth-shell auth-shell--padded">
      <form onSubmit={(event) => void handleSignupSubmit(event)} className="auth-card auth-card--account">
        <h2 className="ui-flush">{t('Complete Your OAuth Sign-Up')}</h2>
        <p className="ui-flush ui-dim">
          {t('Finish the remaining FlowMat profile fields for your {provider} account.', { provider: normalizedProvider ?? '' })}
        </p>
        <input value={userId} onChange={(event) => setUserId(event.target.value)} placeholder={t('User ID')} required />
        <input value={userName} onChange={(event) => setUserName(event.target.value)} placeholder={t('Name')} required />
        <input value={userNickname} onChange={(event) => setUserNickname(event.target.value)} placeholder={t('Nickname')} required />
        <input value={userTel} onChange={(event) => setUserTel(event.target.value)} placeholder={t('Phone number')} required />
        <label className="ui-field">
          <span className="ui-meta">{t('Birth date (optional)')}</span>
          <input type="date" value={userBirth} onChange={(event) => setUserBirth(event.target.value)} />
        </label>
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={t('Password (8 or more characters, not your user ID)')} required minLength={8} />
        {errorMessage && <p className="ui-flush ui-danger ui-small">{errorMessage}</p>}
        <button type="submit" disabled={submitting}>
          {submitting ? t('Completing...') : t('Complete Sign-Up')}
        </button>
        <Link to="/" className="ui-back-link">{t('Cancel')}</Link>
      </form>
    </div>
  )
}
