import { t } from '../../../shared/i18n/t'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'

/** The server's PasswordPolicy: at least 8 characters, at most 72 UTF-8 bytes, not the user's ID or email. */
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_BYTES = 72

export interface PasswordChangeForm {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

export type PasswordChangeField = keyof PasswordChangeForm

export interface PasswordChangeProblem {
  field: PasswordChangeField
  message: string
}

/** The first thing the server would refuse, checked the way PasswordPolicy checks it (trimmed, by code point). */
export function validatePasswordChange(
  form: PasswordChangeForm,
  user: { userId?: string | null; userEmail?: string | null } | undefined,
): PasswordChangeProblem | null {
  if (form.currentPassword.trim() === '') {
    return { field: 'currentPassword', message: t('Enter your current password.') }
  }
  const value = form.newPassword.trim()
  if ([...value].length < PASSWORD_MIN_LENGTH) {
    return { field: 'newPassword', message: t('The new password needs at least {min} characters.', { min: PASSWORD_MIN_LENGTH }) }
  }
  if (new TextEncoder().encode(value).length > PASSWORD_MAX_BYTES) {
    return { field: 'newPassword', message: t('The new password is too long. Keep it to {max} bytes (about 24 Korean characters).', { max: PASSWORD_MAX_BYTES }) }
  }
  const lower = value.toLowerCase()
  const same = (other?: string | null) => other != null && lower === other.trim().toLowerCase()
  if (same(user?.userId) || same(user?.userEmail)) {
    return { field: 'newPassword', message: t('The new password must not be your ID or email.') }
  }
  if (form.confirmPassword !== form.newPassword) {
    return { field: 'confirmPassword', message: t('The two new passwords are not the same.') }
  }
  return null
}

export type PasswordChangeFailure =
  | { kind: 'wrong-current'; message: string }
  | { kind: 'rate-limited'; message: string }
  | { kind: 'signed-out'; message: string }
  | { kind: 'rejected'; message: string }

const POLICY_MESSAGES: Record<string, () => string> = {
  [`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`]: () =>
    t('The new password needs at least {min} characters.', { min: PASSWORD_MIN_LENGTH }),
  [`Password must be at most ${PASSWORD_MAX_BYTES} bytes.`]: () =>
    t('The new password is too long. Keep it to {max} bytes (about 24 Korean characters).', { max: PASSWORD_MAX_BYTES }),
  'Password must not be the user ID or email.': () => t('The new password must not be your ID or email.'),
}

/** The server's answer as something a person can act on. The body has no code, so the status leads and the text follows. */
export function describePasswordChangeError(error: unknown): PasswordChangeFailure {
  const status = typeof error === 'object' && error !== null && 'httpStatus' in error ? Number(error.httpStatus) : 0
  const message = typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : ''
  if (status === 429) {
    return { kind: 'rate-limited', message: t('Too many attempts. Wait about 10 minutes and try again.') }
  }
  if (status === 400 && message === 'Password is incorrect.') {
    return { kind: 'wrong-current', message: t('The current password is wrong. Nothing was changed.') }
  }
  if (status === 401) {
    return { kind: 'signed-out', message: t('Your sign-in has ended. Sign in again, then change the password.') }
  }
  const policy = POLICY_MESSAGES[message]
  if (policy) return { kind: 'rejected', message: policy() }
  if (status === 400 && message) return { kind: 'rejected', message: translateServerMessage(message) }
  return { kind: 'rejected', message: t('The password could not be changed. Try again in a moment.') }
}
