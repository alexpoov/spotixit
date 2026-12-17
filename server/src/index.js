// server/src/index.js
// Entry point of the backend: reads the settings, opens the database and starts listening.
//
// Flask comparison: like `app.run()`. The app itself is built in app.js.

import './loadEnv.js' // MUST stay the first import: it fills process.env from .env
import { loadConfig } from './config.js'
import { getDb } from './db/index.js'
import { createApp } from './app.js'
import { startCleanup } from './cleanup.js'

const config = loadConfig() // stops here with a clear message if .env is incomplete
const db = getDb()
const { app, engine, hub } = createApp({ db, config })
engine.resumeAll() // after a restart, carry on with the games that were being played
startCleanup(db, hub) // delete what has been idle for 24 hours

// We listen only on 127.0.0.1: nginx runs on the same machine and is the only
// one that should talk to us.
app.listen(config.port, '127.0.0.1', () => {
  console.log(`spotixit server listening on http://127.0.0.1:${config.port}`)
})
