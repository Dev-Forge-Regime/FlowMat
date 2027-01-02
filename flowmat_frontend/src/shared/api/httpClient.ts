import { t } from '../i18n/t'
import { normalizeUiError } from '../lib/normalizeUiError'
import type { ApiEnvelope } from '../types/api'
import { refreshAccessToken, tokenStorage } from '../../entities/auth/lib/authSession'

const BASE = '/api'

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'

function isApiEnvelope(value: unknown): value is ApiEnvelope<unknown> {
  return typeof value === 'object' && value !== null && 'success' in value && 'message' in value
}

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = tokenStorage.getAccess()
  if (token) headers['Authorization'] = `Bearer ${token}`
  return headers
}

async function request<T>(method: HttpMethod, path: string, body?: unknown, rawJson = false): Promise<T> {
  if (rawJson) {
    try { if (typeof body !== 'string') throw new Error(); JSON.parse(body) }
    catch { throw new Error('Enter valid JSON.') }
  }
  return requestInternal<T>(method, path, body, false, rawJson, tokenStorage.getSessionVersion())
}

async function readResponseBody(res: Response): Promise<unknown> {
  const text = await res.text()
  if (!text) return null

  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/** No answer, or a proxy's own in its place: what was sent may or may not have arrived. */
function unanswered(method: HttpMethod): string {
  return method === 'GET' ? t('The server is not answering. Try again in a moment.')
    : t('The server did not answer. Look whether it was saved before you try again.')
}

/** A connection that fails, before or while the answer is read, is the browser's TypeError in the browser's own words. */
function noAnswer(method: HttpMethod) {
  return (failure: unknown): never => { throw failure instanceof TypeError ? new Error(unanswered(method)) : failure }
}

function assertCurrentSession(version: number) {
  if (version !== tokenStorage.getSessionVersion()) throw new Error('Your session changed. Please try again.')
}

async function requestInternal<T>(method: HttpMethod, path: string, body: unknown, retried: boolean, rawJson: boolean, sessionVersion: number): Promise<T> {
  assertCurrentSession(sessionVersion)
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: buildHeaders(),
    credentials: 'same-origin',
    body: rawJson ? body as string : body !== undefined ? JSON.stringify(body) : undefined,
  }).catch(noAnswer(method))
  assertCurrentSession(sessionVersion)

  const payload = await readResponseBody(res).catch(noAnswer(method))
  assertCurrentSession(sessionVersion)

  if (!retried && res.status === 401 && !path.startsWith('/auth/')) {
    const refreshed = await refreshAccessToken()
    assertCurrentSession(sessionVersion)
    if (refreshed) {
      return requestInternal<T>(method, path, body, true, rawJson, sessionVersion)
    }
  }

  if (!res.ok) {
    const message =
      isApiEnvelope(payload) && typeof payload.message === 'string' && payload.message.trim().length > 0
        ? payload.message
        : res.status >= 502 && res.status <= 504 ? unanswered(method)
        : typeof payload === 'string' && payload.trim().length > 0
          ? payload
          : `Request failed with status ${res.status}`
    throw normalizeUiError(res.status, message)
  }

  return payload as T
}

export const httpClient = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown) => request<T>('POST', path, body),
  postJson: <T>(path: string, json: string) => request<T>('POST', path, json, true),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  putJson: <T>(path: string, json: string) => request<T>('PUT', path, json, true),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
}
