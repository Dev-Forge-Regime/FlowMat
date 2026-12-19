import { describe, expect, it } from 'vitest'
import { describePasswordChangeError, validatePasswordChange } from './passwordChange'

const user = { userId: 'kim', userEmail: 'kim@example.com' }
const form = (newPassword: string, overrides: Partial<{ currentPassword: string; confirmPassword: string }> = {}) => ({
  currentPassword: 'old-secret',
  newPassword,
  confirmPassword: overrides.confirmPassword ?? newPassword,
  ...overrides,
})

describe('validatePasswordChange (the server PasswordPolicy)', () => {
  it('accepts a password the server takes', () => {
    expect(validatePasswordChange(form('long-enough'), user)).toBeNull()
    // Counted by character after trimming, as the server counts: eight Korean letters are enough.
    expect(validatePasswordChange(form('가나다라마바사아'), user)).toBeNull()
    expect(validatePasswordChange(form('a'.repeat(72)), user)).toBeNull()
  })

  it('refuses what the server refuses, on the field it belongs to', () => {
    expect(validatePasswordChange(form('x', { currentPassword: ' ' }), user)?.field).toBe('currentPassword')
    expect(validatePasswordChange(form('  short  '), user)?.field).toBe('newPassword')
    expect(validatePasswordChange(form('a'.repeat(73)), user)?.message).toContain('72')
    // 25 Korean letters are 75 bytes.
    expect(validatePasswordChange(form('가'.repeat(25)), user)?.field).toBe('newPassword')
    expect(validatePasswordChange(form(' KIM@example.com '), user)?.field).toBe('newPassword')
    expect(validatePasswordChange(form('kimkimkim'), { userId: 'KimKimKim', userEmail: null })?.field).toBe('newPassword')
    expect(validatePasswordChange(form('long-enough', { confirmPassword: 'long-enougj' }), user)?.field).toBe('confirmPassword')
  })
})

describe('describePasswordChangeError', () => {
  it('tells a wrong current password apart from too many attempts', () => {
    expect(describePasswordChangeError({ httpStatus: 400, message: 'Password is incorrect.' }).kind).toBe('wrong-current')
    expect(describePasswordChangeError({ httpStatus: 429, message: 'Too many requests. Please try again later.' }).kind)
      .toBe('rate-limited')
    expect(describePasswordChangeError({ httpStatus: 401, message: 'Authentication is required.' }).kind).toBe('signed-out')
  })

  it('says what a policy refusal means and falls back for anything else', () => {
    expect(describePasswordChangeError({ httpStatus: 400, message: 'Password must not be the user ID or email.' }))
      .toEqual({ kind: 'rejected', message: 'The new password must not be your ID or email.' })
    expect(describePasswordChangeError({ httpStatus: 500, message: 'boom' }).message)
      .toBe('The password could not be changed. Try again in a moment.')
    expect(describePasswordChangeError(new TypeError('Failed to fetch')).kind).toBe('rejected')
  })
})
