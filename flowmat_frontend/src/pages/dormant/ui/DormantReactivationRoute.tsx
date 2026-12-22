import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useReactivateDormantMutation } from '../../../entities/auth/api/useLoginMutation'
import { t } from '../../../shared/i18n/t'

type Phase = 'processing' | 'success' | 'error'

export function DormantReactivationRoute() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [phase, setPhase] = useState<Phase>('processing')
  const [message, setMessage] = useState(() => t('Reactivating your account...'))
  const reactivateMutation = useReactivateDormantMutation()
  const token = searchParams.get('token')

  useEffect(() => {
    if (!token) {
      setPhase('error')
      setMessage(t('Reactivation token is missing.'))
      return
    }

    let cancelled = false

    void reactivateMutation.mutateAsync(token)
      .then(() => {
        if (cancelled) return
        setPhase('success')
        setMessage(t('Your account has been reactivated. Redirecting to login...'))
        window.setTimeout(() => {
          if (!cancelled) {
            navigate('/', { replace: true })
          }
        }, 1800)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setPhase('error')
        setMessage(error instanceof Error ? error.message : t('Failed to reactivate the account.'))
      })

    return () => {
      cancelled = true
    }
  }, [navigate, reactivateMutation, token])

  return (
    <div className="auth-shell auth-shell--padded">
      <div className="auth-card auth-card--account">
        <h2 className="ui-flush">{t('Dormant Account')}</h2>
        <p className={phase === 'error' ? 'ui-flush ui-danger' : 'ui-flush'}>{message}</p>
        {phase !== 'processing' && (
          <Link to="/" className="ui-back-link">
            {t('Back to home')}
          </Link>
        )}
      </div>
    </div>
  )
}
