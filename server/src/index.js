// server/src/index.js
// Entry point of the backend: creates the Express app and starts listening.
//
// Flask comparison: this file is like the `app = Flask(__name__)` + `app.run()`
// pair. In Express, `app.get(path, handler)` plays the role of `@app.route`.

import './loadEnv.js' // MUST stay the first import: it fills process.env from .env
import express from 'express'
import cookieParser from 'cookie-parser'
import { loadConfig } from './config.js'
import { getDb } from './db/index.js'
import { createAuthRouter } from './routes/auth.js'

const config = loadConfig() // stops here with a clear message if .env is incomplete
const db = getDb()

const app = express()

// We sit behind nginx, which terminates HTTPS. Without this Express thinks every
// request is plain http and refuses to set `Secure` cookies.
app.set('trust proxy', 1)

// Middleware: functions that run for every request before the route handler.
app.use(express.json())  // JSON body -> req.body (Flask: request.get_json())
app.use(cookieParser())  // "Cookie: a=1; b=2" -> req.cookies = { a: '1', b: '2' }

// Health check: used to see that the server is alive, and by the web app
// in phase 0 to prove that the frontend can reach the backend.
app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() })
})

// Mount the router: its '/login' becomes '/api/auth/login'.
app.use('/api/auth', createAuthRouter({ db, config }))

// We listen only on 127.0.0.1: nginx runs on the same machine and is the only
// one that should talk to us.
app.listen(config.port, '127.0.0.1', () => {
  console.log(`spotixit server listening on http://127.0.0.1:${config.port}`)
})
