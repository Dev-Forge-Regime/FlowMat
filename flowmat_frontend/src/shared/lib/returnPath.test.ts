import { describe, expect, it, vi } from 'vitest'
import { isOwnRoute, rememberReturnPath, safeReturnPath, takeReturnPath } from './returnPath'

describe('safeReturnPath', () => {
  it.each(['/crm/', '/crm/deals?stage=lead#top', '/projects/p1/sales?opportunity=o1', '/crm/?q=a%2Fb'])('takes %s', (path) => {
    expect(safeReturnPath(path)).toBe(path)
  })

  it.each([
    null, '', 'crm/', 'https://evil.test/', 'javascript:alert(1)', 'data:text/html,x', '//evil.test', '///evil.test', '/\\evil.test',
    '\\\\evil.test', '/crm\\..\\x', '/%2F%2Fevil.test', '/%2fevil.test', '/%5Cevil.test', '/%5cevil.test', '/%252F%252Fevil.test',
    '/%25252525252Fevil.test', '%2F%2Fevil.test', '/\t/evil.test', '/\n/evil.test', '/crm/\u0000', '/%09/evil.test', '/%0d%0aevil',
    '/crm/%7F', '/..//evil.test', '/.//evil.test', '/%2e%2e//evil.test', '/%E0%A4%A', `/${'a'.repeat(2000)}`, ' /crm/',
  ])('refuses %j', (path) => {
    expect(safeReturnPath(path)).toBeNull()
  })

  it.each([
    '/', '/?next=/crm/', '/#x', '/crm/..', '/oauth2/success?code=x', '/OAuth2/Success/', '/%6Fauth2/success',
    '/crm/%2e%2e/oauth2/success', '/reactivate-account?token=x', '/api/oauth2/authorization/google',
  ])('refuses the sign-in page %s', (path) => {
    expect(safeReturnPath(path)).toBeNull()
  })

  it('tells FlowMat\'s own pages from the rest of the origin', () => {
    expect(isOwnRoute('/projects/p1/sales?opportunity=o1')).toBe(true)
    expect(isOwnRoute('/organizations')).toBe(true)
    expect(isOwnRoute('/crm/')).toBe(false)
    expect(isOwnRoute('/projects-export/')).toBe(false)
  })

  it('keeps a path once, checked again when read', () => {
    const stored = new Map<string, string>()
    vi.stubGlobal('window', { sessionStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    } })
    rememberReturnPath('/crm/')
    expect(takeReturnPath()).toBe('/crm/')
    expect(takeReturnPath()).toBeNull()
    window.sessionStorage.setItem('flowmat_return_path', '//evil.test')
    expect(takeReturnPath()).toBeNull()
    vi.unstubAllGlobals()
  })
})
