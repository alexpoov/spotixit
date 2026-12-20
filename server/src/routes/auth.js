// server/src/routes/auth.js
// The HTTP endpoints for the Host's Spotify login.
//
//   GET  /api/auth/login     send the browser to Spotify
//   GET  /api/auth/callback  Spotify sends the browser back here with ?code
//   GET  /api/auth/me        who am I? (the frontend calls this on load)
//   POST /api/auth/logout
//
// An Express Router is a mini-app with its own routes that is mounted on a
// path - the same idea as a Flask Blueprint.

import { Router } from 'express'
import { randomBytes } from 'node:crypto'
import {
  buildAuthorizeUrl, exchangeCode, fetchProfile, saveTokens,
} from '../spotify/auth.js'
import {
  HOST_COOKIE, createHostSession, destroyHostSession, hostCookieOptions, createHostAuth,
} from '../auth/hostSession.js'

const STATE_COOKIE = 'spotixit_oauth_state'

export function createAuthRouter({ db, config, fetchFn = fetch }) {
  const router = Router()
  const hostAuth = createHostAuth(db)

  // Where to send the browser when it is all over: the frontend, with a short
  // status in the query string that the page can show.
  const backToFrontend = (res, status) => {
    const url = new URL(config.frontendUrl)
    url.searchParams.set('login', status)
    res.redirect(url.toString())
  }

  router.get('/login', (req, res) => {
    // `state` = a random value. We remember it in a short-lived cookie and
    // Spotify echoes it back; if the two differ, the callback was not
    // started by us (a "login CSRF" attack) and we refuse it.
    const state = randomBytes(16).toString('base64url')
    res.cookie(STATE_COOKIE, state, {
      httpOnly: true, sameSite: 'lax', secure: config.isProduction,
      path: config.cookiePath, maxAge: 10 * 60 * 1000,
    })
    res.redirect(buildAuthorizeUrl(config, state))
  })

  router.get('/callback', async (req, res) => {
    const { code, state, error } = req.query
    const expected = req.cookies?.[STATE_COOKIE]
    res.clearCookie(STATE_COOKIE, { path: config.cookiePath })

    if (error) return backToFrontend(res, 'denied') // user pressed "cancel" at Spotify
    if (typeof code !== 'string') {
      return res.status(400).json({ error: 'missing code' })
    }
    if (!expected) {
      // The usual cause in development: the login was started from
      // http://localhost:5173, so the cookie belongs to "localhost" and is not
      // sent to 127.0.0.1. Another cause: reloading the callback URL (the
      // cookie is deleted after its first use).
      return res.status(400).json({
        error: 'login cookie missing: start the login again from http://127.0.0.1:5173 (not localhost)',
      })
    }
    if (state !== expected) {
      return res.status(400).json({ error: 'login state does not match, please start the login again' })
    }

    try {
      const tokens = await exchangeCode(config, code, fetchFn)
      const profile = await fetchProfile(tokens.access_token, fetchFn)

      // The game needs Premium to control playback. `product` is sometimes
      // missing in the API answer; block only when we clearly see it is not premium.
      if (profile.product && profile.product !== 'premium') {
        return backToFrontend(res, 'not_premium')
      }

      saveTokens(db, config, {
        hostSpotifyId: profile.id,
        displayName: profile.display_name || profile.id,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresInSec: tokens.expires_in,
      })
      res.cookie(HOST_COOKIE, createHostSession(db, profile.id), hostCookieOptions(config))
      backToFrontend(res, 'ok')
    } catch (err) {
      console.error('spotify login failed:', err.message) // message only: never log tokens
      // A 403 from Spotify's /me means: this account is not in the app's "User management" list.
      backToFrontend(res, err.status === 403 ? 'not_registered' : 'error')
    }
  })

  router.get('/me', hostAuth, (req, res) => {
    res.json({ displayName: req.hostAccount.displayName })
  })

  router.post('/logout', (req, res) => {
    const token = req.cookies?.[HOST_COOKIE]
    if (token) destroyHostSession(db, token)
    res.clearCookie(HOST_COOKIE, { path: config.cookiePath })
    res.json({ ok: true })
  })

  return router
}
