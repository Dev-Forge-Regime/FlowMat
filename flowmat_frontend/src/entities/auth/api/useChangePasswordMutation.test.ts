import { QueryClient, type MutationOptions } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ client: undefined as QueryClient | undefined }))
vi.mock('@tanstack/react-query', async (original) => ({
  ...await original<typeof import('@tanstack/react-query')>(),
  useMutation: (options: MutationOptions<unknown, Error, unknown>) => ({
    mutateAsync: (input: unknown) => mock.client!.getMutationCache().build(mock.client!, options).execute(input),
  }),
}))

const values = new Map<string, string>()
beforeEach(() => {
  vi.resetModules()
  mock.client = new QueryClient()
  values.clear()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } }))
  vi.stubGlobal('navigator', {})
})
afterEach(() => { mock.client?.clear(); vi.unstubAllGlobals() })

const token = (user: string, n: number) => `fixture.${btoa(JSON.stringify({ sub: user, n }))}.signature`

describe('useChangePasswordMutation', () => {
  it('sends the two passwords and keeps this device signed in with the new token', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { accessToken: token('kim', 2) }, message: null })))
    vi.stubGlobal('fetch', fetchMock)
    const { tokenStorage } = await import('../lib/authSession')
    tokenStorage.setAccessToken(token('kim', 1), { cookieBacked: true })
    const version = tokenStorage.getSessionVersion()
    const { useChangePasswordMutation } = await import('./useChangePasswordMutation')

    await useChangePasswordMutation().mutateAsync({ currentPassword: 'old-secret', newPassword: 'new-secret' })

    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe('/api/auth/password')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('same-origin')
    expect(JSON.parse(init.body as string)).toEqual({ currentPassword: 'old-secret', newPassword: 'new-secret' })
    expect(tokenStorage.getAccess()).toBe(token('kim', 2))
    expect(tokenStorage.hasCookieBackedSession()).toBe(true)
    // The same person: requests already on their way are not thrown away as another session's.
    expect(tokenStorage.getSessionVersion()).toBe(version)
  })

  it('keeps the old token when the current password is wrong', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ success: false, data: null, message: 'Password is incorrect.' }), { status: 400 })))
    const { tokenStorage } = await import('../lib/authSession')
    tokenStorage.setAccessToken(token('kim', 1), { cookieBacked: true })
    const { useChangePasswordMutation } = await import('./useChangePasswordMutation')

    await expect(useChangePasswordMutation().mutateAsync({ currentPassword: 'wrong', newPassword: 'new-secret' }))
      .rejects.toMatchObject({ httpStatus: 400, message: 'Password is incorrect.' })
    expect(tokenStorage.getAccess()).toBe(token('kim', 1))
  })
})
