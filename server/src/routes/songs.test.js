// server/src/routes/songs.test.js
// Song picking, with a fake Spotify (no network, no real account).
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { openDatabase } from '../db/index.js'
import { loadConfig } from '../config.js'
import { createApp } from '../app.js'
import { createHostSession, HOST_COOKIE } from '../auth/hostSession.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { SpotifyApiError } from '../spotify/api.js'

const config = loadConfig({
  SPOTIFY_CLIENT_ID: 'cid', SPOTIFY_CLIENT_SECRET: 's', SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:3000/cb',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('hex'), AVATARS_DIR: '/nonexistent', MIN_PLAYERS: '2',
})

const track = (id) => ({ trackId: id, uri: `spotify:track:${id}`, title: `Song ${id}`, artist: 'Artist', albumArt: 'img', durationMs: 180000 })

/** A game in the picking phase with a host and two players (3 songs each). */
async function start({ searchImpl, searchLimiter } = {}) {
  const db = openDatabase(':memory:')
  db.prepare('INSERT INTO spotify_accounts VALUES (?, ?, ?, ?, ?)').run('host1', 'Host One', 'x', 'y', 0)
  const hostCookie = `${HOST_COOKIE}=${createHostSession(db, 'host1')}`

  const searches = []
  const getSpotify = () => ({
    searchTracks: async (query) => {
      searches.push(query)
      if (searchImpl) return searchImpl(query)
      return ['a', 'b', 'c', 'd', 'e'].map(track) // always the same 5 tracks
    },
  })

  const { app } = createApp({ db, config, getSpotify, searchLimiter })
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function call(method, path, { body, token, cookie } = {}) {
    const headers = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    if (cookie) headers.Cookie = cookie
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  const host = (await call('POST', '/api/rooms', { cookie: hostCookie, body: { songsPerPlayer: 3, nickname: 'Host', playlistName: 'Test mix' } })).body
  const code = host.state.code
  const ann = (await call('POST', '/api/rooms/join', { body: { code, nickname: 'Ann' } })).body

  return {
    db, call, host, ann, code, searches,
    close: () => { server.closeAllConnections(); server.close() },
    startPicking: () => call('POST', '/api/rooms/start', { token: host.token }),
    search: (token, query) => call('GET', `/api/songs/search?q=${encodeURIComponent(query)}`, { token }),
    add: (token, trackId) => call('POST', '/api/songs', { token, body: { trackId } }),
  }
}

test('search and picking only work in the picking phase', async () => {
  const t = await start()
  try {
    assert.equal((await t.search(t.ann.token, 'hello')).status, 409) // still in the lobby
    await t.startPicking()
    assert.equal((await t.search(t.ann.token, 'hello')).status, 200)
    assert.equal((await t.call('GET', '/api/songs/search?q=hello')).status, 401) // needs a token
  } finally { t.close() }
})

test('search returns tracks with a status and ignores very short queries', async () => {
  const t = await start()
  try {
    await t.startPicking()
    const r = await t.search(t.ann.token, 'hello')
    assert.equal(r.body.tracks.length, 5)
    assert.ok(r.body.tracks.every((x) => x.status === 'free'))
    assert.equal((await t.search(t.ann.token, 'h')).body.tracks.length, 0)
    assert.equal(t.searches.length, 1) // the short query never reached Spotify
  } finally { t.close() }
})

test('adding: limit N, no duplicates in the room, status is mine / taken', async () => {
  const t = await start()
  try {
    await t.startPicking()
    await t.search(t.ann.token, 'hello') // fills the track memory

    assert.equal((await t.add(t.ann.token, 'a')).status, 201)
    assert.equal((await t.add(t.host.token, 'a')).status, 409) // somebody already has it
    assert.equal((await t.add(t.ann.token, 'a')).status, 409)

    await t.add(t.ann.token, 'b')
    const third = await t.add(t.ann.token, 'c')
    assert.equal(third.body.songs.length, 3)
    assert.equal((await t.add(t.ann.token, 'd')).status, 409) // 4th song is over the limit

    // what the host sees: Ann's songs are 'taken', but not whose they are
    const forHost = (await t.search(t.host.token, 'hello')).body.tracks
    assert.deepEqual(forHost.map((x) => x.status), ['taken', 'taken', 'taken', 'free', 'free'])
    const forAnn = (await t.search(t.ann.token, 'hello')).body.tracks
    assert.deepEqual(forAnn.map((x) => x.status), ['mine', 'mine', 'mine', 'free', 'free'])
    assert.ok(!JSON.stringify(forHost).includes('Ann'))
  } finally { t.close() }
})

test('a track that was never in a search result cannot be added (no made-up songs)', async () => {
  const t = await start()
  try {
    await t.startPicking()
    assert.equal((await t.add(t.ann.token, 'never-searched-id')).status, 409)
  } finally { t.close() }
})

test('mine shows only my songs; delete works only on my own songs', async () => {
  const t = await start()
  try {
    await t.startPicking()
    await t.search(t.ann.token, 'hello')
    const annSong = (await t.add(t.ann.token, 'a')).body.songs[0]
    await t.add(t.host.token, 'b')

    assert.deepEqual((await t.call('GET', '/api/songs/mine', { token: t.ann.token })).body.songs.map((s) => s.trackId), ['a'])
    assert.deepEqual((await t.call('GET', '/api/songs/mine', { token: t.host.token })).body.songs.map((s) => s.trackId), ['b'])

    assert.equal((await t.call('DELETE', `/api/songs/${annSong.id}`, { token: t.host.token })).status, 404) // not his
    const after = await t.call('DELETE', `/api/songs/${annSong.id}`, { token: t.ann.token })
    assert.equal(after.status, 200)
    assert.equal(after.body.songs.length, 0)
    assert.equal((await t.add(t.host.token, 'a')).status, 201) // free again
  } finally { t.close() }
})

test('locking needs exactly N songs, freezes my list, and unlocking brings it back', async () => {
  const t = await start()
  try {
    await t.startPicking()
    await t.search(t.ann.token, 'hello')
    await t.add(t.ann.token, 'a')

    assert.equal((await t.call('POST', '/api/songs/lock', { token: t.ann.token })).status, 409) // 1 of 3
    await t.add(t.ann.token, 'b')
    await t.add(t.ann.token, 'c')
    assert.equal((await t.call('POST', '/api/songs/lock', { token: t.ann.token })).status, 200)

    const songId = (await t.call('GET', '/api/songs/mine', { token: t.ann.token })).body.songs[0].id
    assert.equal((await t.add(t.ann.token, 'd')).status, 409)
    assert.equal((await t.call('DELETE', `/api/songs/${songId}`, { token: t.ann.token })).status, 409)

    // everybody sees who is locked
    const state = (await t.call('GET', '/api/rooms/me', { token: t.host.token })).body.state
    assert.deepEqual(state.players.map((p) => [p.nickname, p.locked]), [['Host', false], ['Ann', true]])

    assert.equal((await t.call('POST', '/api/songs/unlock', { token: t.ann.token })).status, 200)
    assert.equal((await t.call('DELETE', `/api/songs/${songId}`, { token: t.ann.token })).status, 200)
  } finally { t.close() }
})

test('Spotify problems become friendly errors', async () => {
  const cases = [
    [new SpotifyApiError(429, 'limit', { retryAfterSec: 30 }), 429],
    [new SpotifyApiError(401, 'token'), 503],
    [new SpotifyApiError(500, 'boom'), 502],
  ]
  for (const [error, expected] of cases) {
    const t = await start({ searchImpl: async () => { throw error } })
    try {
      await t.startPicking()
      assert.equal((await t.search(t.ann.token, 'hello')).status, expected)
    } finally { t.close() }
  }
})

test('search is limited per player, not per IP address', async () => {
  const t = await start({ searchLimiter: createRateLimiter({ windowMs: 60_000, max: 2, keyOf: (req) => `p${req.player.id}` }) })
  try {
    await t.startPicking()
    const statuses = []
    for (let i = 0; i < 3; i++) statuses.push((await t.search(t.ann.token, 'hello')).status)
    assert.deepEqual(statuses, [200, 200, 429])
    assert.equal((await t.search(t.host.token, 'hello')).status, 200) // same IP, other player: still fine
  } finally { t.close() }
})
