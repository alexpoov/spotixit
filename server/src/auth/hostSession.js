// server/src/auth/hostSession.js
// The browser session of a logged-in Host (cookie `spotixit_host`).
//
// Why a cookie here and a header for players? The Spotify login ends with a
// full-page redirect, and only cookies travel with such navigations. HttpOnly
// means page JavaScript cannot read the cookie, so even an XSS bug could not
// steal it.

import { randomBytes } from 'node:crypto'
import { hashToken } from './playerToken.js'

export const HOST_COOKIE = 'spotixit_host'
export const HOST_SESSION_TTL_MS = 24 * 60 * 60 * 1000

/** Creates a session in the db and returns the raw token to put into the cookie. */
export function createHostSession(db, hostSpotifyId, now = Date.now()) {
  const token = randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO host_sessions (token_hash, host_spotify_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(hashToken(token), hostSpotifyId, now, now + HOST_SESSION_TTL_MS)
  return token
}

export function destroyHostSession(db, token) {
  db.prepare('DELETE FROM host_sessions WHERE token_hash = ?').run(hashToken(token))
}

/** Options for res.cookie(). `config` comes from loadConfig(). */
export function hostCookieOptions(config) {
  return {
    httpOnly: true,                 // invisible to page JavaScript
    sameSite: 'lax',                // not sent on cross-site POSTs (CSRF protection), but sent on the redirect back from Spotify
    secure: config.isProduction,    // HTTPS only in production
    path: config.cookiePath,
    maxAge: HOST_SESSION_TTL_MS,
  }
}

/**
 * Middleware: requires a logged-in Host. Sets req.hostAccount = { spotifyId, displayName }.
 * (Not `req.host`: in Express 5 that is a built-in read-only property.)
 * Needs cookie-parser before it (that is what fills req.cookies).
 */
export function createHostAuth(db, now = () => Date.now()) {
  const find = db.prepare(`
    SELECT s.host_spotify_id, s.expires_at, a.display_name
    FROM host_sessions s
    JOIN spotify_accounts a ON a.host_spotify_id = s.host_spotify_id
    WHERE s.token_hash = ?
  `)
  return function hostAuth(req, res, next) {
    const token = req.cookies?.[HOST_COOKIE]
    const row = token ? find.get(hashToken(token)) : undefined
    if (!row || row.expires_at < now()) {
      return res.status(401).json({ error: 'not logged in' })
    }
    req.hostAccount = { spotifyId: row.host_spotify_id, displayName: row.display_name }
    next()
  }
}
