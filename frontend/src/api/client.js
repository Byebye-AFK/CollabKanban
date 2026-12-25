import { parseApiError } from './apiError'
import { API_BASE_URL } from './config'

// ── Shared authenticated request helper ─────────────────────────
// One copy of the fetch plumbing (base URL, JSON headers, bearer token,
// error parsing) for every authenticated api module, so cross-cutting
// behaviour such as "a 401 means the session is over" lives in one place.

let sessionEndedHandler = null
// Many requests are usually in flight when a token expires; they all come
// back 401 together. Remembering which token already ended makes that burst
// one event no matter how 200s and 401s interleave, while a fresh sign-in
// (a different token) can still end later.
let endedForToken = null

/** The stored token; null when there is none or storage is blocked. */
export function readToken() {
  try {
    return localStorage.getItem('jwt_token')
  } catch {
    return null
  }
}

/**
 * Registers the function to run when the server (HTTP 401) or the socket
 * says the session is no longer valid. Registering also re-arms the guard,
 * so a fresh sign-in can end again later.
 * @param {(() => void) | null} fn
 */
export function setSessionEndedHandler(fn) {
  sessionEndedHandler = typeof fn === 'function' ? fn : null
  endedForToken = null
}

/**
 * Tells the app the session ended; runs the handler once per token.
 * @param {string|null} [token] the token that was rejected, default the stored one
 */
export function notifySessionEnded(token = readToken()) {
  const key = token ?? ''
  if (endedForToken === key) return
  endedForToken = key
  try {
    sessionEndedHandler?.()
  } catch (err) {
    console.error('Session-ended handler failed:', err)
  }
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: object|string|FormData, signal?: AbortSignal }} [options]
 *   An object body is JSON-serialised; a string is assumed already serialised;
 *   FormData is sent as it is, so the browser sets the multipart Content-Type.
 * @returns {Promise<any>} parsed JSON, or null for 204
 */
export async function request(path, { method = 'GET', body, signal } = {}) {
  // The token this request was sent with, kept so a late 401 can be judged
  // against the session that is current when it arrives.
  const token = readToken()
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    ...(signal && { signal }),
    headers: {
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: isForm || typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })

  // A 401 for an old token (the user has since signed in again) or for a
  // request that carried no token says nothing about the current session.
  if (res.status === 401 && token && readToken() === token) notifySessionEnded(token)

  // err.status carries the code (callers branch on it, e.g. 409 is an
  // optimistic-lock conflict); err.message is the backend's own message.
  if (!res.ok) throw await parseApiError(res)

  if (res.status === 204) return null
  return res.json()
}
