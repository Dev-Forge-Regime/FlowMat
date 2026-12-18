import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useChangePasswordMutation } from '../../../entities/auth/api/useChangePasswordMutation'
import { t } from '../../../shared/i18n/t'
import {
  describePasswordChangeError,
  validatePasswordChange,
  type PasswordChangeFailure,
  type PasswordChangeForm,
  type PasswordChangeProblem,
} from '../model/passwordChange'

const EMPTY: PasswordChangeForm = { currentPassword: '', newPassword: '', confirmPassword: '' }

/** /account/password: a signed-in person changes their password; this device stays signed in, the others are signed out. */
export function PasswordChangeRoute() {
  const currentUser = useCurrentUserQuery().data
  const mutation = useChangePasswordMutation()
  const [form, setForm] = useState<PasswordChangeForm>(EMPTY)
  const [problem, setProblem] = useState<PasswordChangeProblem | null>(null)
  const [failure, setFailure] = useState<PasswordChangeFailure | null>(null)
  const [done, setDone] = useState(false)

  function update(field: keyof PasswordChangeForm, value: string) {
    setForm((previous) => ({ ...previous, [field]: value }))
    setProblem(null)
    setFailure(null)
    setDone(false)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mutation.isPending) return
    const found = validatePasswordChange(form, currentUser)
    setProblem(found)
    setFailure(null)
    setDone(false)
    if (found) return
    try {
      await mutation.mutateAsync({ currentPassword: form.currentPassword, newPassword: form.newPassword })
      setForm(EMPTY)
      setDone(true)
    } catch (error) {
      setFailure(describePasswordChangeError(error))
    }
  }

  const fieldError = (field: keyof PasswordChangeForm) =>
    problem?.field === field ? <span id={`${field}-error`} className="ui-danger ui-small">{problem.message}</span> : null
  const describedBy = (field: keyof PasswordChangeForm) => (problem?.field === field ? `${field}-error` : undefined)

  return (
    <div className="app-page ui-page--screen ui-page--narrow ui-page--start">
      <header className="ui-head--page">
        <Link to="/" className="ui-back-link ui-back-link--plain">← {t('Home')}</Link>
        <h1 className="ui-flush">{t('Change password')}</h1>
      </header>

      <form className="ui-card" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <p className="ui-lede ui-flush">
          {t('After the change, this device stays signed in. Other devices and browsers are signed out and need the new password.')}
        </p>

        <div className="ui-field">
          <label htmlFor="currentPassword">{t('Current password')}</label>
          <input
            id="currentPassword"
            type="password"
            name="currentPassword"
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={(event) => update('currentPassword', event.target.value)}
            aria-invalid={problem?.field === 'currentPassword' || failure?.kind === 'wrong-current'}
            aria-describedby={describedBy('currentPassword')}
          />
          {fieldError('currentPassword')}
        </div>

        <div className="ui-field">
          <label htmlFor="newPassword">{t('New password')}</label>
          <input
            id="newPassword"
            type="password"
            name="newPassword"
            autoComplete="new-password"
            value={form.newPassword}
            onChange={(event) => update('newPassword', event.target.value)}
            aria-invalid={problem?.field === 'newPassword'}
            aria-describedby={[describedBy('newPassword'), 'newPassword-hint'].filter(Boolean).join(' ')}
          />
          {fieldError('newPassword')}
          <span id="newPassword-hint" className="ui-hint">{t('At least 8 characters, not your ID or email.')}</span>
        </div>

        <div className="ui-field">
          <label htmlFor="confirmPassword">{t('New password again')}</label>
          <input
            id="confirmPassword"
            type="password"
            name="confirmPassword"
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={(event) => update('confirmPassword', event.target.value)}
            aria-invalid={problem?.field === 'confirmPassword'}
            aria-describedby={describedBy('confirmPassword')}
          />
          {fieldError('confirmPassword')}
        </div>

        {failure && (
          <p role="alert" data-failure={failure.kind} className="ui-danger ui-flush">{failure.message}</p>
        )}
        {done && (
          <p role="status" className="ui-success ui-flush">
            {t('Password changed. You are still signed in here; other devices need to sign in again with the new password.')}
          </p>
        )}

        <div className="ui-actions">
          <button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? t('Changing…') : t('Change password')}
          </button>
        </div>
      </form>
    </div>
  )
}
