/**
 * Where to go after signing in (`/?next=/crm/`). Only a page of this origin is taken; anything else is null, and the
 * person stays on the home.
 */
export const RETURN_PARAM = 'next'

const STORAGE_KEY = 'flowmat_return_path'
const BASE = 'http://flowmat.invalid'
const MAX_LENGTH = 2000
/** The sign-in pages themselves, which a return would only loop through. */
const SIGN_IN = /^\/(?:$|reactivate-account(?:\/|$)|oauth2(?:\/|$)|api(?:\/|$))/
/** What FlowMat's own router serves; any other path of the origin needs a full page load. */
const OWN = /^\/(?:admin|account|organizations|projects|invite|editor-demo)(?:[/?#]|$)/i

function hasControl(text: string): boolean {
  return [...text].some((char) => {
    const code = char.charCodeAt(0)
    return code < 32 || (code >= 127 && code < 160)
  })
}

function localPath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') && !hasControl(path)
}

export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > MAX_LENGTH || hasControl(raw) || raw.includes('\\') || !localPath(raw)) return null
  try {
    const url = new URL(raw, BASE)
    if (url.origin !== BASE) return null
    // The path is decoded until it stops changing: an encoded slash, backslash or control character is refused too.
    let path = url.pathname
    for (let round = 0; ; round += 1) {
      if (!localPath(path)) return null
      const next = decodeURIComponent(path)
      if (next === path) break
      if (round === 3) return null
      path = next
    }
    const page = new URL(path.replace(/[?#]/g, '_'), BASE).pathname.toLowerCase().replace(/(?<=.)\/+$/, '')
    if (!localPath(page) || SIGN_IN.test(page)) return null
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return null
  }
}

export function isOwnRoute(path: string): boolean {
  return OWN.test(path)
}

/** Kept for the tab, so that signing in through OAuth, which leaves the page, still knows where to return. */
export function rememberReturnPath(path: string | null): void {
  if (path) window.sessionStorage.setItem(STORAGE_KEY, path)
  else window.sessionStorage.removeItem(STORAGE_KEY)
}

/** Read once, and checked again: storage is not trusted more than the address bar. */
export function takeReturnPath(): string | null {
  const path = safeReturnPath(window.sessionStorage.getItem(STORAGE_KEY))
  rememberReturnPath(null)
  return path
}
