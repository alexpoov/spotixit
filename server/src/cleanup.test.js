// server/src/cleanup.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from './db/index.js'
import { cleanup } from './cleanup.js'
import { SESSION_TTL_MS } from './auth/playerAuth.js'

const DAY = SESSION_TTL_MS
const hub = { closed: [], closeRoom(id) { this.closed.push(id) } }

function seed() {
  const db = openDatabase(':memory:')
  hub.closed = []
  const now = 10 * DAY
  const room = (code, host, lastActivity) => {
    const id = Number(db.prepare('INSERT INTO rooms (code, host_spotify_id, songs_per_player, created_at, last_activity) VALUES (?, ?, 3, ?, ?)')
      .run(code, host, lastActivity, lastActivity).lastInsertRowid)
    const pid = Number(db.prepare('INSERT INTO players (room_id, token_hash, nickname, joined_at) VALUES (?, ?, ?, ?)').run(id, `h${code}`, 'P', now).lastInsertRowid)
    db.prepare('INSERT INTO songs (room_id, player_id, spotify_track_id, uri, title, artist, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, pid, `t${code}`, 'u', 't', 'a', 1000)
    return id
  }
  for (const h of ['old', 'fresh', 'idle']) db.prepare('INSERT INTO spotify_accounts VALUES (?, ?, ?, ?, ?)').run(h, h, 'a', 'r', 0)
  return { db, now, room }
}

test('old rooms are deleted with everything that belongs to them; fresh ones stay', () => {
  const { db, now, room } = seed()
  const oldRoom = room('OLDD', 'old', now - DAY - 1000)
  const freshRoom = room('FRSH', 'fresh', now - 1000)

  const result = cleanup(db, hub, now)
  assert.equal(result.rooms, 1)
  assert.deepEqual(hub.closed, [oldRoom])
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE id = ?').get(oldRoom).n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM players WHERE room_id = ?').get(oldRoom).n, 0) // cascade
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM songs WHERE room_id = ?').get(oldRoom).n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE id = ?').get(freshRoom).n, 1)
})

test('expired host sessions go; Spotify tokens go when nothing needs them', () => {
  const { db, now, room } = seed()
  room('FRSH', 'fresh', now - 1000) // the "fresh" host has a live room
  db.prepare('INSERT INTO host_sessions VALUES (?, ?, ?, ?)').run('s1', 'idle', now - 2 * DAY, now - DAY)  // expired
  db.prepare('INSERT INTO host_sessions VALUES (?, ?, ?, ?)').run('s2', 'old', now - 1000, now + DAY)    // still valid

  const result = cleanup(db, hub, now)
  assert.equal(result.sessions, 1)
  // "idle": no session, no room -> its tokens are deleted. "fresh": has a room. "old": has a valid session.
  assert.deepEqual(db.prepare('SELECT host_spotify_id AS h FROM spotify_accounts ORDER BY h').all().map((r) => r.h), ['fresh', 'old'])
  assert.equal(result.accounts, 1)
})
