// server/src/cleanup.js
// Housekeeping: what is old goes away, so the database does not fill up and
// old tokens do not linger.
//
//   * rooms with no activity for 24 hours are deleted (and with them, by the
//     database's ON DELETE CASCADE: players, songs, rounds, votes, points)
//   * expired host login sessions are deleted
//   * a Host's saved Spotify tokens are deleted once they are not needed any
//     more: no valid login session and no room of that Host is left
//
// "Activity" = any request of a player (see playerAuth.js), so a game that is
// being played is never touched.

import { SESSION_TTL_MS } from './auth/playerAuth.js'

const EVERY_MS = 30 * 60 * 1000 // run every 30 minutes

/** One cleaning round. Returns how much was deleted (handy for tests and the log). */
export function cleanup(db, hub, now = Date.now()) {
  const stale = db.prepare('SELECT id FROM rooms WHERE last_activity < ?').all(now - SESSION_TTL_MS)
  for (const { id } of stale) {
    hub.closeRoom(id) // hang up on anybody still connected
    db.prepare('DELETE FROM rooms WHERE id = ?').run(id)
  }

  const sessions = db.prepare('DELETE FROM host_sessions WHERE expires_at < ?').run(now).changes

  const accounts = db.prepare(`
    DELETE FROM spotify_accounts
    WHERE host_spotify_id NOT IN (SELECT host_spotify_id FROM host_sessions)
      AND host_spotify_id NOT IN (SELECT host_spotify_id FROM rooms)`).run().changes

  return { rooms: stale.length, sessions, accounts }
}

export function startCleanup(db, hub) {
  const run = () => {
    try {
      const result = cleanup(db, hub)
      if (result.rooms || result.sessions || result.accounts) console.log('cleanup:', result)
    } catch (err) {
      console.error('cleanup failed:', err.message)
    }
  }
  run() // once at startup, then regularly
  setInterval(run, EVERY_MS).unref()
}
