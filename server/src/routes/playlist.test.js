// server/src/routes/playlist.test.js
// Creating the playlist, with a fake Spotify that records what it is asked to do.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { openDatabase } from '../db/index.js'
import { loadConfig } from '../config.js'
import { createApp } from '../app.js'
import { describePlaylist } from './playlist.js'
import { createHostSession, HOST_COOKIE } from '../auth/hostSession.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spotixit-'))
const coversDir = path.join(tmp, 'covers')
fs.mkdirSync(coversDir)
await sharp({ create: { width: 300, height: 300, channels: 3, background: '#468' } }).jpeg().toFile(path.join(coversDir, 'blue.jpg'))
const namesFile = path.join(tmp, 'names.txt')
fs.writeFileSync(namesFile, 'Dice Name One\n')

const config = loadConfig({
  SPOTIFY_CLIENT_ID: 'cid', SPOTIFY_CLIENT_SECRET: 's', SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:3000/cb',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('hex'), AVATARS_DIR: '/nonexistent', MIN_PLAYERS: '2',
  COVERS_DIR: coversDir, NAMES_FILE: namesFile,
})

const track = (id) => ({ trackId: id, uri: `spotify:track:${id}`, title: `Song ${id}`, artist: 'A', albumArt: null, durationMs: 1000 })
const ids = ['a', 'b', 'c', 'd', 'e', 'f']

/** Two players, 3 songs each, everybody locked (unless `lockAll` is false). */
async function start({ lockAll = true, failure = {}, roomExtra = {} } = {}) {
  const db = openDatabase(':memory:')
  db.prepare('INSERT INTO spotify_accounts VALUES (?, ?, ?, ?, ?)').run('host1', 'Host One', 'x', 'y', 0)
  const hostCookie = `${HOST_COOKIE}=${createHostSession(db, 'host1')}`

  const log = [] // what the fake Spotify was asked to do, in order
  let created = 0
  const fakes = {
    searchTracks: async () => ids.map(track),
    createPlaylist: async (name, description) => {
      log.push(['createPlaylist', name, description])
      if (failure.createPlaylist) throw new Error('boom')
      created++
      return { id: `PL${created}`, url: `https://open.spotify.com/playlist/PL${created}`, uri: `spotify:playlist:PL${created}` }
    },
    setItems: async (id, uris) => {
      log.push(['setItems', id, uris])
      if (failure.setItems) { failure.setItems = false; throw new Error('boom') } // fails once
    },
    uploadCover: async (id, jpeg) => {
      log.push(['uploadCover', id, jpeg.length])
      if (failure.cover) throw new Error('cover boom')
    },
  }
  const { app } = createApp({ db, config, getSpotify: () => fakes })
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}`
  async function call(method, path, { body, token, cookie } = {}) {
    const headers = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    if (cookie) headers.Cookie = cookie
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
    const type = res.headers.get('content-type') ?? ''
    return { status: res.status, type, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) }
  }

  const host = (await call('POST', '/api/rooms', { cookie: hostCookie, body: { songsPerPlayer: 3, nickname: 'Host', playlistName: 'Test mix', ...roomExtra } })).body
  const ann = (await call('POST', '/api/rooms/join', { body: { code: host.state.code, nickname: 'Ann' } })).body
  await call('POST', '/api/rooms/start', { token: host.token })
  await call('GET', '/api/songs/search?q=hello', { token: host.token }) // fills the track memory
  for (const [player, mine] of [[host, ids.slice(0, 3)], [ann, ids.slice(3)]]) {
    for (const id of mine) await call('POST', '/api/songs', { token: player.token, body: { trackId: id } })
    if (lockAll) await call('POST', '/api/songs/lock', { token: player.token })
  }
  return { db, call, base, host, ann, hostCookie, log, close: () => { server.closeAllConnections(); server.close() } }
}

test('the dice and the cover list work', async () => {
  const t = await start()
  try {
    assert.equal((await t.call('GET', '/api/playlist/names/random')).body.name, 'Dice Name One')
    assert.deepEqual((await t.call('GET', '/api/playlist/covers')).body.covers, ['blue.jpg'])
  } finally { t.close() }
})

test('cover preview: needs the host login, returns a JPEG, refuses unknown files', async () => {
  const t = await start()
  try {
    assert.equal((await t.call('GET', '/api/playlist/covers/preview?title=Hi')).status, 401)
    const ok = await t.call('GET', '/api/playlist/covers/preview?title=Hi&file=blue.jpg', { cookie: t.hostCookie })
    assert.equal(ok.status, 200)
    assert.match(ok.type, /image\/jpeg/)
    assert.equal((await sharp(ok.body).metadata()).width, 640)
    assert.equal((await t.call('GET', '/api/playlist/covers/preview?file=../x.jpg', { cookie: t.hostCookie })).status, 404)
    assert.equal((await t.call('GET', '/api/playlist/covers/preview', { cookie: t.hostCookie })).status, 200) // generated background
  } finally { t.close() }
})

test('the playlist description names the players, the date and the service', () => {
  assert.equal(describePlaylist(['Alex', 'Ann', 'Bob'], '17 Dec 2026'), 'Played by Alex, Ann, Bob on 17 Dec 2026. Made with spotixit.')
  const many = describePlaylist(Array.from({ length: 12 }, (_, i) => `${'x'.repeat(24)}${i}`), '17 Dec 2026')
  assert.ok([...many].length <= 300)
  assert.ok(many.endsWith('…'))
})

test('creating a room: the name is required, the cover is validated', async () => {
  const bad = await start({ roomExtra: {} })
  try {
    const hostCookie = bad.hostCookie
    const r = await bad.call('POST', '/api/rooms', { cookie: hostCookie, body: { songsPerPlayer: 3, nickname: 'H', coverFile: '../../etc/passwd' } })
    assert.equal(r.status, 400)
    const noName = await bad.call('POST', '/api/rooms', { cookie: hostCookie, body: { songsPerPlayer: 3, nickname: 'H' } })
    assert.equal(noName.status, 400)
    const named = await bad.call('POST', '/api/rooms', { cookie: hostCookie, body: { songsPerPlayer: 3, nickname: 'H', playlistName: '  My Mix  ' } })
    assert.equal(named.body.state.settings.playlistName, 'My Mix')
  } finally { bad.close() }
})

test('create: shuffles once, makes the playlist with all songs, uploads the cover, moves on', async () => {
  const t = await start({ roomExtra: { playlistName: 'Friday Mix', coverFile: 'blue.jpg' } })
  try {
    const res = await t.call('POST', '/api/playlist/create', { token: t.host.token })
    assert.equal(res.status, 200)
    assert.equal(res.body.playlistUrl, 'https://open.spotify.com/playlist/PL1')
    assert.equal(res.body.coverUploaded, true)

    assert.deepEqual(t.log.map((l) => l[0]), ['createPlaylist', 'setItems', 'uploadCover'])
    assert.equal(t.log[0][1], 'Friday Mix')
    assert.match(t.log[0][2], /^Played by Host, Ann on \d{1,2} \w{3} \d{4}\. Made with spotixit\.$/)

    // all 6 songs, each exactly once, in the order that was saved as `position`
    const sent = t.log[1][2]
    assert.deepEqual([...sent].sort(), ids.map((i) => `spotify:track:${i}`))
    const saved = t.db.prepare('SELECT uri FROM songs ORDER BY position').all().map((r) => r.uri)
    assert.deepEqual(sent, saved)

    const state = (await t.call('GET', '/api/rooms/me', { token: t.host.token })).body.state
    assert.equal(state.status, 'playing')
    assert.equal(state.playlistUrl, 'https://open.spotify.com/playlist/PL1')

    // it is over: cannot be created again, and songs can no longer change
    assert.equal((await t.call('POST', '/api/playlist/create', { token: t.host.token })).status, 409)
    assert.equal((await t.call('POST', '/api/songs/unlock', { token: t.ann.token })).status, 409)
  } finally { t.close() }
})

test('create is refused for non-hosts and when somebody has not locked', async () => {
  const t = await start({ lockAll: false })
  try {
    assert.equal((await t.call('POST', '/api/playlist/create', { token: t.ann.token })).status, 403)
    assert.equal((await t.call('POST', '/api/playlist/create', { token: t.host.token })).status, 409)
    assert.equal(t.log.length, 0) // Spotify was never touched
  } finally { t.close() }
})

test('a failure half way can be retried: same order, no second playlist', async () => {
  const t = await start({ failure: { setItems: true } })
  try {
    const first = await t.call('POST', '/api/playlist/create', { token: t.host.token })
    assert.equal(first.status, 500)
    assert.equal(t.db.prepare('SELECT status FROM rooms').get().status, 'picking') // still retryable
    const firstOrder = t.db.prepare('SELECT uri FROM songs ORDER BY position').all().map((r) => r.uri)

    const second = await t.call('POST', '/api/playlist/create', { token: t.host.token })
    assert.equal(second.status, 200)
    assert.equal(t.log.filter((l) => l[0] === 'createPlaylist').length, 1) // not created twice
    assert.deepEqual(t.log.filter((l) => l[0] === 'setItems')[1][2], firstOrder) // not reshuffled
  } finally { t.close() }
})

test('a failing cover upload does not stop the game', async () => {
  const t = await start({ failure: { cover: true } })
  try {
    const res = await t.call('POST', '/api/playlist/create', { token: t.host.token })
    assert.equal(res.status, 200)
    assert.equal(res.body.coverUploaded, false)
    assert.equal(t.db.prepare('SELECT status FROM rooms').get().status, 'playing')
  } finally { t.close() }
})

test('the host can remove a player; the player is thrown out, others are updated', async () => {
  const t = await start({ lockAll: false })
  try {
    const annId = t.ann.playerId
    assert.equal((await t.call('POST', `/api/rooms/players/${annId}/remove`, { token: t.ann.token })).status, 403) // not the host
    assert.equal((await t.call('POST', `/api/rooms/players/${t.host.playerId}/remove`, { token: t.host.token })).status, 400) // not himself
    assert.equal((await t.call('POST', '/api/rooms/players/9999/remove', { token: t.host.token })).status, 404)

    assert.equal((await t.call('POST', `/api/rooms/players/${annId}/remove`, { token: t.host.token })).status, 200)
    assert.equal((await t.call('GET', '/api/rooms/me', { token: t.ann.token })).status, 401)
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM songs WHERE player_id = ?').get(annId).n, 0) // her songs went with her
    assert.equal((await t.call('GET', '/api/rooms/me', { token: t.host.token })).body.state.players.length, 1)
  } finally { t.close() }
})

test('the cover is kept and shown to the players of the game (even if the Spotify upload fails)', async () => {
  const t = await start({ failure: { cover: true }, roomExtra: { coverFile: 'blue.jpg' } })
  try {
    assert.equal((await t.call('GET', '/api/playlist/cover')).status, 401) // needs a token
    assert.equal((await t.call('GET', '/api/playlist/cover', { token: t.ann.token })).status, 404) // not made yet
    assert.equal((await t.call('GET', '/api/rooms/me', { token: t.ann.token })).body.state.playlistCover, false)

    await t.call('POST', '/api/playlist/create', { token: t.host.token })

    const cover = await t.call('GET', '/api/playlist/cover', { token: t.ann.token })
    assert.equal(cover.status, 200)
    assert.match(cover.type, /image\/jpeg/)
    assert.equal((await sharp(cover.body).metadata()).width, 640)
    assert.equal((await t.call('GET', '/api/rooms/me', { token: t.ann.token })).body.state.playlistCover, true)
  } finally { t.close() }
})

// ---- the Host's own photo as the cover ----

const photoJpeg = () => sharp({ create: { width: 900, height: 1200, channels: 3, background: '#a63' } }).jpeg().toBuffer()
/** Sends a raw body (a picture), the way the browser does. */
async function send(t, method, path, { body, type = 'image/jpeg', token, cookie } = {}) {
  const headers = { 'Content-Type': type }
  if (token) headers.Authorization = `Bearer ${token}`
  if (cookie) headers.Cookie = cookie
  const res = await fetch(t.base + path, { method, headers, body })
  const ct = res.headers.get('content-type') ?? ''
  return { status: res.status, type: ct, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) }
}

test('photo preview: host login needed, answers with a square JPEG, refuses wrong or huge uploads', async () => {
  const t = await start()
  try {
    const photo = await photoJpeg()
    assert.equal((await send(t, 'POST', '/api/playlist/covers/preview-photo?title=Hi', { body: photo })).status, 401)

    const ok = await send(t, 'POST', '/api/playlist/covers/preview-photo?title=Hi', { body: photo, cookie: t.hostCookie })
    assert.equal(ok.status, 200)
    assert.equal((await sharp(ok.body).metadata()).width, 640)

    const garbage = await send(t, 'POST', '/api/playlist/covers/preview-photo', { body: Buffer.from('nope'), cookie: t.hostCookie })
    assert.equal(garbage.status, 400)
    const wrongType = await send(t, 'POST', '/api/playlist/covers/preview-photo', { body: photo, type: 'text/plain', cookie: t.hostCookie })
    assert.equal(wrongType.status, 400) // the body was not read as a picture
    const huge = await send(t, 'POST', '/api/playlist/covers/preview-photo', { body: Buffer.alloc(7 * 1024 * 1024), cookie: t.hostCookie })
    assert.equal(huge.status, 413)
    assert.equal(huge.body.error, 'that file is too big')
  } finally { t.close() }
})

test('a photo is stored as the finished cover, and that exact cover goes to Spotify', async () => {
  const t = await start({ roomExtra: { playlistName: 'Photo mix' } })
  try {
    const photo = await photoJpeg()
    // only the Host may set it
    assert.equal((await send(t, 'PUT', '/api/playlist/photo', { body: photo, token: t.ann.token })).status, 403)
    assert.equal((await send(t, 'PUT', '/api/playlist/photo', { body: Buffer.from('nope'), token: t.host.token })).status, 400)
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM room_covers').get().n, 0)

    assert.equal((await send(t, 'PUT', '/api/playlist/photo', { body: photo, token: t.host.token })).status, 200)
    const stored = t.db.prepare('SELECT jpeg FROM room_covers').get().jpeg
    assert.notDeepEqual(stored, photo) // a finished cover (square, with the title), not the original
    assert.equal((await sharp(stored).metadata()).width, 640)

    const created = await t.call('POST', '/api/playlist/create', { token: t.host.token })
    assert.equal(created.body.coverUploaded, true)
    assert.equal(t.log.find((l) => l[0] === 'uploadCover')[2], stored.length) // the stored one was uploaded
    assert.deepEqual((await t.call('GET', '/api/playlist/cover', { token: t.ann.token })).body, stored)

    // after the game starts the cover can no longer be changed
    assert.equal((await send(t, 'PUT', '/api/playlist/photo', { body: photo, token: t.host.token })).status, 409)
  } finally { t.close() }
})

test('the photo is deleted together with the room', async () => {
  const t = await start()
  try {
    await send(t, 'PUT', '/api/playlist/photo', { body: await photoJpeg(), token: t.host.token })
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM room_covers').get().n, 1)
    t.db.prepare('DELETE FROM rooms').run() // what the 24h cleanup does
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM room_covers').get().n, 0)
  } finally { t.close() }
})

test('Auto: the seed is kept with the room and used for the cover; odd seeds are ignored', async () => {
  const t = await start()
  try {
    const seedOf = async (coverSeed, extra = {}) => {
      const r = await t.call('POST', '/api/rooms', { cookie: t.hostCookie, body: { songsPerPlayer: 3, nickname: 'H', playlistName: 'Seeded', coverSeed, ...extra } })
      assert.equal(r.status, 201)
      return t.db.prepare('SELECT cover_seed FROM rooms ORDER BY id DESC LIMIT 1').get().cover_seed
    }
    assert.equal(await seedOf(4242), 4242)
    assert.equal(await seedOf(-1), null)
    assert.equal(await seedOf('3'), null)
    assert.equal(await seedOf(1e9), null)
    assert.equal(await seedOf(7, { coverFile: 'blue.jpg' }), null) // a template wins, the seed is meaningless
  } finally { t.close() }
})

test('Auto preview: every seed gives another gradient, the same seed gives the same one', async () => {
  const t = await start()
  try {
    const get = async (query) => (await t.call('GET', `/api/playlist/covers/preview?title=Hi${query}`, { cookie: t.hostCookie })).body
    const [a, b, a2, none, junk] = [await get('&seed=1'), await get('&seed=2'), await get('&seed=1'), await get(''), await get('&seed=abc')]
    assert.notDeepEqual(a, b)
    assert.deepEqual(a, a2)
    assert.deepEqual(none, junk) // a missing or odd seed means the old title-based look
  } finally { t.close() }
})
