// server/src/app.js
// Builds the Express app. It lives in its own file (instead of index.js) so that
// the tests can create an app with an in-memory database and a fake Spotify,
// without opening a port or reading .env.

import express from 'express'
import cookieParser from 'cookie-parser'
import { createAuthRouter } from './routes/auth.js'
import { createRoomsRouter } from './routes/rooms.js'
import { HttpError } from './httpError.js'
import { createAvatarsRouter } from './routes/avatars.js'
import { createSongsRouter } from './routes/songs.js'
import { createPlaylistRouter } from './routes/playlist.js'
import { createGameRouter } from './routes/game.js'
import { createEngine } from './game/engine.js'
import { createSpotifyClient, SpotifyApiError } from './spotify/api.js'
import { SpotifyAuthError } from './spotify/auth.js'
import { createHub } from './game/hub.js'

export function createApp({
  db, config, fetchFn = fetch, joinLimiter, searchLimiter, previewLimiter,
  now = () => Date.now(), autoTimers = true, // tests pass a fake clock and switch the timers off
  // How to get a Spotify client for a Host. Tests replace this with a fake.
  getSpotify = (hostSpotifyId) => createSpotifyClient({ db, config, hostSpotifyId, fetchFn }),
}) {
  const app = express()

  // We sit behind nginx, which terminates HTTPS. Without this Express thinks every
  // request is plain http (and refuses Secure cookies / sees nginx's IP for everybody).
  app.set('trust proxy', 1)

  // Middleware: functions that run for every request before the route handler.
  app.use(express.json())  // JSON body -> req.body (Flask: request.get_json())
  app.use(cookieParser())  // "Cookie: a=1; b=2" -> req.cookies = { a: '1', b: '2' }

  const hub = createHub(db, config, now)
  const engine = createEngine({ db, hub, getSpotify, now, autoTimers })

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, time: new Date().toISOString() })
  })

  // Mount the routers: a route '/login' in the auth router becomes '/api/auth/login'.
  app.use('/api/auth', createAuthRouter({ db, config, fetchFn }))
  app.use('/api/rooms', createRoomsRouter({ db, config, hub, now, joinLimiter }))
  app.use('/api/avatars', createAvatarsRouter({ config }))
  app.use('/api/songs', createSongsRouter({ db, config, hub, getSpotify, searchLimiter }))
  app.use('/api/playlist', createPlaylistRouter({ db, config, hub, getSpotify, previewLimiter }))
  app.use('/api/game', createGameRouter({ db, hub, engine, getSpotify }))

  // Error handler (4 arguments = Express knows it is an error handler).
  // Anything thrown in a route ends up here.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })

    // Problems on the Spotify side, shown to players in a friendly way.
    if (err instanceof SpotifyApiError && err.status === 429) {
      res.set('Retry-After', String(err.retryAfterSec ?? 5))
      return res.status(429).json({ error: 'Spotify is busy, try again in a few seconds' })
    }
    if (err instanceof SpotifyAuthError || (err instanceof SpotifyApiError && err.status === 401)) {
      console.error('spotify auth problem:', err.message)
      return res.status(503).json({ error: "The host's Spotify connection expired: the host has to log in again" })
    }
    if (err instanceof SpotifyApiError) {
      console.error('spotify error:', err.status, err.message)
      return res.status(502).json({ error: 'Spotify did not answer properly, try again' })
    }
    // Errors made by the client that Express / middleware detected themselves
    // (malformed JSON -> 400, missing avatar file -> 404, ...).
    if (err.status === 413) return res.status(413).json({ error: 'that file is too big' })
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'bad request' })
    console.error('unexpected error:', err.message)
    res.status(500).json({ error: 'internal error' })
  })

  return { app, hub, engine }
}
