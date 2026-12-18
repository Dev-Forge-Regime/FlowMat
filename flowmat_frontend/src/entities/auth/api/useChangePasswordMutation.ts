import { useMutation } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'
import { tokenStorage, withRefreshCookieLock } from '../lib/authSession'
import type { TokenResponse } from './useLoginMutation'

export interface PasswordChangeRequest {
  currentPassword: string
  newPassword: string
}

/**
 * POST /auth/password (docs/operations/login-security.md §2): the server ends every other device's session and answers
 * this one with a new access token, its refresh token going to the HttpOnly cookie as at login.
 */
async function changePassword(request: PasswordChangeRequest): Promise<TokenResponse> {
  const envelope = await httpClient.post<ApiEnvelope<TokenResponse>>('/auth/password', request)
  return unwrapApiResponse(envelope)
}

/** Keeps this device signed in with the token the server gave back, stored the way login stores it. */
export function useChangePasswordMutation() {
  return useMutation({
    // The lock keeps a refresh from sending the old cookie while the server swaps it.
    mutationFn: (request: PasswordChangeRequest) => withRefreshCookieLock(async () => {
      const data = await changePassword(request)
      tokenStorage.setAccessToken(data.accessToken, { cookieBacked: true })
      return data
    }),
  })
}
