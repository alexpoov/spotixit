// server/src/app.js
// Builds the Express app. It lives in its own file (instead of index.js) so that
// the tests can create an app with an in-memory database and a fake Spotify,
// without opening a port or reading .env.

import express from 'express'
import cookieParser from 'cookie-parser'
import { createAuthRouter } from './routes/auth.js'
import { createRoomsRouter, HttpError } from './routes/rooms.js'
import { createAvatarsRouter } from './routes/avatars.js'
import { createHub } from './game/hub.js'

export function createApp({ db, config, fetchFn = fetch, joinLimiter }) {
  const app = express()

  // We sit behind nginx, which terminates HTTPS. Without this Express thinks every
  // request is plain http (and refuses Secure cookies / sees nginx's IP for everybody).
  app.set('trust proxy', 1)

  // Middleware: functions that run for every request before the route handler.
  app.use(express.json())  // JSON body -> req.body (Flask: request.get_json())
  app.use(cookieParser())  // "Cookie: a=1; b=2" -> req.cookies = { a: '1', b: '2' }

  const hub = createHub(db, config)

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, time: new Date().toISOString() })
  })

  // Mount the routers: a route '/login' in the auth router becomes '/api/auth/login'.
  app.use('/api/auth', createAuthRouter({ db, config, fetchFn }))
  app.use('/api/rooms', createRoomsRouter({ db, config, hub, joinLimiter }))
  app.use('/api/avatars', createAvatarsRouter({ config }))

  // Error handler (4 arguments = Express knows it is an error handler).
  // Anything thrown in a route ends up here.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
    // Errors made by the client that Express / middleware detected themselves
    // (malformed JSON -> 400, missing avatar file -> 404, ...).
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'bad request' })
    console.error('unexpected error:', err.message)
    res.status(500).json({ error: 'internal error' })
  })

  return { app, hub }
}
