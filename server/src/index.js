// server/src/index.js
// Entry point of the backend: creates the Express app and starts listening.
//
// Flask comparison: this file is like the `app = Flask(__name__)` + `app.run()`
// pair. In Express, `app.get(path, handler)` plays the role of `@app.route`.

import express from 'express'
import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Load variables from server/.env into `process.env` (like python-dotenv).
// We build the path from this file's location, so it works no matter which
// folder the command is started from. (ES modules have no __dirname, hence
// the fileURLToPath dance.)
const here = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(here, '..', '.env') })

const app = express()

// Middleware: a function that runs for every request before the route handler.
// This one parses JSON bodies into `req.body` (Flask: `request.get_json()`).
app.use(express.json())

// Health check: used to see that the server is alive, and by the web app
// in phase 0 to prove that the frontend can reach the backend.
app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() })
})

// PORT comes from .env (or defaults to 3000). We listen only on 127.0.0.1:
// nginx runs on the same machine and is the only one that should talk to us.
const port = Number(process.env.PORT) || 3000
app.listen(port, '127.0.0.1', () => {
  console.log(`spotixit server listening on http://127.0.0.1:${port}`)
})
