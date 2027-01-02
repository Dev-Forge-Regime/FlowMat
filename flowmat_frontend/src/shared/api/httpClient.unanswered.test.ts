import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClient } from './httpClient'

vi.mock('../../entities/auth/lib/authSession', () => ({ tokenStorage: { getAccess: () => 'access', getSessionVersion: () => 0 }, refreshAccessToken: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())

describe('no answer', () => {
  it.each([['a cut line', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a proxy\'s own page', () => Promise.resolve(new Response('<h1>502 Bad Gateway</h1>', { status: 502 }))]])(
    'says after %s that what was sent may have been saved', async (_, answer) => {
      vi.stubGlobal('fetch', vi.fn(answer))
      await expect(httpClient.get('/items')).rejects.toMatchObject({ message: 'The server is not answering. Try again in a moment.' })
      await expect(httpClient.post('/items', {})).rejects.toMatchObject({ message: expect.stringContaining('Look whether it was saved') })
    })

  it('keeps the words of a service that did answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"success":false,"data":null,"message":"Nothing was done."}', { status: 502 })))
    await expect(httpClient.post('/items', {})).rejects.toMatchObject({ httpStatus: 502, message: 'Nothing was done.' })
  })
})
