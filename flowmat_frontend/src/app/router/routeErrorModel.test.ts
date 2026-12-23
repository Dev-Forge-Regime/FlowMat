import { describe, expect, it } from 'vitest'
import { errorDetail, isMissingChunk } from './routeErrorModel'

describe('a screen that failed', () => {
  it('knows a screen file that could not be loaded from a fault in the screen', () => {
    expect(isMissingChunk(new TypeError('Failed to fetch dynamically imported module: https://x/assets/A-1.js'))).toBe(true)
    expect(isMissingChunk(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isMissingChunk(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(false)
  })

  it('shows the name and message with tokens, queries and e-mail addresses masked', () => {
    const detail = errorDetail(new Error(
      'GET https://x/api/invite?token=abc123 for kim@example.com with Bearer eyJhbGci.eyJzdWIi.c2ln failed'))
    expect(detail).toBe('Error: GET https://x/api/invite for [e-mail] with Bearer [hidden] failed')
  })

  it('keeps a router error response to its status', () => {
    expect(errorDetail({ status: 404, statusText: 'Not Found', data: { secret: 'x' } })).toBe('404 Not Found')
  })
})
