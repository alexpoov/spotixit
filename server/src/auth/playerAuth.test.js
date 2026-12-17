// server/src/auth/playerAuth.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from '../db/index.js'
import { generatePlayerToken, hashToken } from './playerToken.js'
import { createPlayerAuth, requireHost, SESSION_TTL_MS } from './playerAuth.js'

// Builds a db with one room and one player, returns the player's real token.
function setup(isHost = 0) {
  const db = openDatabase(':memory:')
  const t0 = 1_000_000
  const roomId = db.prepare(
    'INSERT INTO rooms (code, host_spotify_id, songs_per_player, created_at, last_activity) VALUES (?, ?, ?, ?, ?)',
  ).run('ABCD', 'host', 3, t0, t0).lastInsertRowid
  const token = generatePlayerToken()
  db.prepare('INSERT INTO players (room_id, token_hash, nickname, is_host, joined_at) VALUES (?, ?, ?, ?, ?)')
    .run(roomId, hashToken(token), 'Ann', isHost, t0)
  return { db, token, t0 }
}

// Minimal fake request / response objects (we only need what the middleware touches).
function fakeReq(authorization) {
  return { get: (name) => (name.toLowerCase() === 'authorization' ? authorization : undefined) }
}
function fakeRes() {
  return { code: null, body: null, status(c) { this.code = c; return this }, json(b) { this.body = b; return this } }
}
function run(middleware, req) {
  const res = fakeRes()
  let nextCalled = false
  middleware(req, res, () => { nextCalled = true })
  return { res, nextCalled }
}

test('a valid token identifies the player and keeps the room alive', () => {
  const { db, token, t0 } = setup()
  const auth = createPlayerAuth(db, () => t0 + 1000)
  const req = fakeReq(`Bearer ${token}`)
  const { nextCalled } = run(auth, req)
  assert.ok(nextCalled)
  assert.equal(req.player.nickname, 'Ann')
  assert.equal(req.room.code, 'ABCD')
  assert.equal(db.prepare('SELECT last_activity AS t FROM rooms').get().t, t0 + 1000)
})

test('missing, malformed and unknown tokens get 401', () => {
  const { db } = setup()
  const auth = createPlayerAuth(db)
  for (const header of [undefined, '', 'Bearer', 'Basic abc', 'Bearer nope']) {
    const { res, nextCalled } = run(auth, fakeReq(header))
    assert.equal(res.code, 401)
    assert.equal(nextCalled, false)
  }
})

test('a session idle for more than 24h is expired', () => {
  const { db, token, t0 } = setup()
  const auth = createPlayerAuth(db, () => t0 + SESSION_TTL_MS + 1)
  const { res } = run(auth, fakeReq(`Bearer ${token}`))
  assert.equal(res.code, 401)
  assert.equal(res.body.error, 'session expired')
})

test('the token itself is not stored in the database', () => {
  const { db, token } = setup()
  const stored = db.prepare('SELECT token_hash FROM players').get().token_hash
  assert.notEqual(stored, token)
  assert.equal(stored, hashToken(token))
})

test('requireHost lets only the host through', () => {
  assert.equal(run(requireHost, { player: { isHost: false } }).res.code, 403)
  assert.ok(run(requireHost, { player: { isHost: true } }).nextCalled)
})
