// web/src/lib/api.js
// Small helpers for talking to our backend.
//
// The player's token lives in localStorage: the browser keeps it across
// refreshes and restarts (until the user clears site data). The key is prefixed
// with "spotixit:" because localStorage is shared by every page of the same
// domain (alexpoov.com), and we don't want to collide with other apps there.

const TOKEN_KEY = 'spotixit:token'

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token) => {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

// BASE_URL is "/" locally and "/spotixit/" in production (set in the Vite config),
// so URLs are never hard-coded with the prefix.
export const apiUrl = (path) => `${import.meta.env.BASE_URL}api${path}`

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/**
 * Calls the backend and returns the parsed JSON.
 * Throws ApiError (with the server's message) when the answer is not 2xx.
 */
export async function api(method, path, body) {
  const headers = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const res = await fetch(apiUrl(path), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error || `request failed (${res.status})`)
  return data
}

/**
 * Sends a picture (raw bytes, not JSON) and returns the answer: parsed JSON, or a
 * Blob when `as: 'blob'` (used for the cover preview, which answers with a JPEG).
 */
export async function apiSendImage(method, path, blob, { as = 'json' } = {}) {
  const headers = { 'Content-Type': 'image/jpeg' }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(apiUrl(path), { method, headers, body: blob })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new ApiError(res.status, data?.error || `request failed (${res.status})`)
  }
  return as === 'blob' ? res.blob() : res.json()
}
