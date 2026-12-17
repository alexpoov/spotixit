// server/src/auth/playerAuth.js
// Express middleware that finds out WHO is calling.
//
// Middleware = a function (req, res, next) that runs before the route handler.
// Calling next() passes the request on; answering with res.status(401)... stops
// it. In Flask this would be a decorator like @login_required, or a function
// registered with @app.before_request.
//
// After it succeeds, route handlers can read `req.player` and `req.room`.

import { hashToken } from './playerToken.js'

// A room (and its players) stays valid for 24h since the last activity.
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000

/**
 * Builds the middleware. We pass `db` in (instead of importing the shared one)
 * so tests can use an in-memory database.
 */
export function createPlayerAuth(db, now = () => Date.now()) {
  const findPlayer = db.prepare(`
    SELECT
      p.id AS player_id, p.room_id, p.nickname, p.avatar, p.is_host, p.locked,
      r.code AS room_code, r.status AS room_status, r.last_activity
    FROM players p
    JOIN rooms r ON r.id = p.room_id
    WHERE p.token_hash = ?
  `)
  const touchRoom = db.prepare('UPDATE rooms SET last_activity = ? WHERE id = ?')

  return function playerAuth(req, res, next) {
    // Header looks like: "Authorization: Bearer abc123..."
    const header = req.get('authorization') || ''
    const [scheme, token] = header.split(' ')
    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({ error: 'missing token' })
    }

    const row = findPlayer.get(hashToken(token))
    if (!row) {
      return res.status(401).json({ error: 'unknown token' })
    }

    const time = now()
    if (time - row.last_activity > SESSION_TTL_MS) {
      return res.status(401).json({ error: 'session expired' })
    }

    touchRoom.run(time, row.room_id) // any request keeps the room alive for another 24h

    req.player = {
      id: row.player_id,
      nickname: row.nickname,
      avatar: row.avatar,
      isHost: row.is_host === 1,
      locked: row.locked === 1,
    }
    req.room = { id: row.room_id, code: row.room_code, status: row.room_status }
    next()
  }
}

/** Use after playerAuth on routes only the Host may call (start game, next song...). */
export function requireHost(req, res, next) {
  if (!req.player?.isHost) {
    return res.status(403).json({ error: 'host only' })
  }
  next()
}
