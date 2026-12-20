// server/src/spotify/auth.js
// Everything about talking to accounts.spotify.com (OAuth) and keeping the
// Host's tokens fresh.
//
// OAuth "Authorization Code" flow in short:
//   1. we send the browser to Spotify's login page with our client_id + scopes
//   2. the user agrees; Spotify sends the browser back to our redirect URI with ?code=...
//   3. the server swaps that one-time code (+ client secret) for tokens:
//        access token  - lives 1 hour, used for API calls
//        refresh token - long-lived, used to get a new access token
// The client secret never leaves the server.
//
// Functions that call the network take `fetchFn` as a parameter (default: the
// global fetch), so tests can pass a fake one instead of hitting Spotify.

import { encrypt, decrypt } from '../auth/crypto.js'

const ACCOUNTS = 'https://accounts.spotify.com'
const API = 'https://api.spotify.com/v1'

// What we ask the Host to allow:
export const SCOPES = [
  'user-read-private',           // to see whether the account is Premium
  'playlist-modify-public',      // create the playlist and add songs (public, so friends can open the link)
  'playlist-modify-private',
  'ugc-image-upload',            // playlist cover
  'user-read-playback-state',    // devices + "what is playing now"
  'user-modify-playback-state',  // start the playlist on the speakers
  'user-read-currently-playing',
]

// `status` (optional) is the HTTP status Spotify answered with, so callers can tell cases apart.
export class SpotifyAuthError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

/** The URL of Spotify's login page that we redirect the browser to. */
export function buildAuthorizeUrl(config, state) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.spotify.clientId,
    scope: SCOPES.join(' '),
    redirect_uri: config.spotify.redirectUri,
    state, // random value we check on the way back (protects against forged callbacks)
  })
  return `${ACCOUNTS}/authorize?${params}`
}

// Both token requests are the same POST with different bodies.
async function requestTokens(config, body, fetchFn) {
  const basic = Buffer.from(`${config.spotify.clientId}:${config.spotify.clientSecret}`).toString('base64')
  const res = await fetchFn(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // `error` is a short code like "invalid_grant"; it contains no secrets.
    // `error` is a short code like "invalid_grant"; it contains no secrets.
    throw new SpotifyAuthError(`Spotify token request failed: ${res.status} ${data.error ?? ''}`.trim(), res.status)
  }
  return data
}

/** Swaps the one-time ?code for tokens. */
export function exchangeCode(config, code, fetchFn = fetch) {
  return requestTokens(config, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.spotify.redirectUri,
  }, fetchFn)
}

/** Asks Spotify for a new access token. */
export function refreshAccessToken(config, refreshToken, fetchFn = fetch) {
  return requestTokens(config, { grant_type: 'refresh_token', refresh_token: refreshToken }, fetchFn)
}

/** Who is this? Returns { id, display_name, product, ... } */
export async function fetchProfile(accessToken, fetchFn = fetch) {
  const res = await fetchFn(`${API}/me`, { headers: { Authorization: `Bearer ${accessToken}` } })
  // 403 here = the account is not on the app's allow-list (development mode: "User management").
  if (!res.ok) throw new SpotifyAuthError(`Spotify /me failed: ${res.status}`, res.status)
  return res.json()
}

/** Saves (or updates) the Host's tokens, encrypted. */
export function saveTokens(db, config, { hostSpotifyId, displayName, accessToken, refreshToken, expiresInSec }, now = Date.now()) {
  db.prepare(`
    INSERT INTO spotify_accounts (host_spotify_id, display_name, access_token_enc, refresh_token_enc, expires_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (host_spotify_id) DO UPDATE SET
      display_name      = excluded.display_name,
      access_token_enc  = excluded.access_token_enc,
      refresh_token_enc = excluded.refresh_token_enc,
      expires_at        = excluded.expires_at
  `).run(
    hostSpotifyId,
    displayName,
    encrypt(accessToken, config.encryptionKey),
    encrypt(refreshToken, config.encryptionKey),
    now + expiresInSec * 1000,
  )
}

// If two requests ask for a refresh at the same moment, they share one call to
// Spotify (refresh tokens may be rotated, so two parallel refreshes could clash).
const refreshesInFlight = new Map()

/**
 * Returns an access token that is valid right now, refreshing it first if it
 * expires within a minute. Every Spotify API call should get its token here.
 */
export async function getValidAccessToken(db, config, hostSpotifyId, { fetchFn = fetch, now = () => Date.now() } = {}) {
  const row = db.prepare('SELECT * FROM spotify_accounts WHERE host_spotify_id = ?').get(hostSpotifyId)
  if (!row) throw new SpotifyAuthError('host is not logged in')

  if (row.expires_at - now() > 60_000) {
    return decrypt(row.access_token_enc, config.encryptionKey)
  }

  if (!refreshesInFlight.has(hostSpotifyId)) {
    const job = (async () => {
      const oldRefresh = decrypt(row.refresh_token_enc, config.encryptionKey)
      const data = await refreshAccessToken(config, oldRefresh, fetchFn)
      saveTokens(db, config, {
        hostSpotifyId,
        displayName: row.display_name,
        accessToken: data.access_token,
        // Spotify only sometimes sends a new refresh token; if not, keep the old one.
        refreshToken: data.refresh_token ?? oldRefresh,
        expiresInSec: data.expires_in,
      }, now())
      return data.access_token
    })().finally(() => refreshesInFlight.delete(hostSpotifyId))
    refreshesInFlight.set(hostSpotifyId, job)
  }
  return refreshesInFlight.get(hostSpotifyId)
}
