// server/src/spotify/api.test.js
// Spotify is faked: a queue of canned answers, so no network and no real account.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { openDatabase } from '../db/index.js'
import { loadConfig } from '../config.js'
import { saveTokens } from './auth.js'
import { createSpotifyClient, SpotifyApiError } from './api.js'

const config = loadConfig({
  SPOTIFY_CLIENT_ID: 'cid', SPOTIFY_CLIENT_SECRET: 'csecret',
  SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:3000/cb', TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
})

// A client whose Spotify answers come from `answers` (one per call, in order).
function setup(answers) {
  const db = openDatabase(':memory:')
  saveTokens(db, config, { hostSpotifyId: 'h', displayName: 'H', accessToken: 'TOKEN', refreshToken: 'R', expiresInSec: 3600 }, 0)
  const calls = []
  const sleeps = []
  const fetchFn = async (url, init) => {
    calls.push({ url: new URL(url), init })
    const a = answers.shift()
    return {
      ok: a.status >= 200 && a.status < 300,
      status: a.status,
      headers: { get: (name) => a.headers?.[name.toLowerCase()] ?? null },
      text: async () => (a.body === undefined ? '' : JSON.stringify(a.body)),
    }
  }
  const client = createSpotifyClient({
    db, config, hostSpotifyId: 'h', fetchFn, now: () => 1000,
    sleep: async (ms) => { sleeps.push(ms) },
    searchCache: new Map2(),
  })
  return { client, calls, sleeps }
}
// tiny stand-in cache for tests (same get/set shape as the real one)
class Map2 { m = new Map(); get(k) { return this.m.get(k) } set(k, v) { this.m.set(k, v) } }

const rawTrack = (id, extra = {}) => ({
  id, uri: `spotify:track:${id}`, name: `Song ${id}`, duration_ms: 200000,
  artists: [{ name: 'A' }, { name: 'B' }],
  album: { images: [{ url: 'big' }, { url: 'mid' }, { url: 'small' }] },
  ...extra,
})

test('search simplifies tracks, drops unplayable ones, caps the limit, and sends the token', async () => {
  const { client, calls } = setup([{ status: 200, body: { tracks: { items: [rawTrack('1'), rawTrack('2', { is_playable: false })] } } }])
  const tracks = await client.searchTracks('  hello ', 50)
  assert.deepEqual(tracks, [{ trackId: '1', uri: 'spotify:track:1', title: 'Song 1', artist: 'A, B', albumArt: 'mid', durationMs: 200000 }])
  assert.equal(calls[0].url.searchParams.get('limit'), '10')
  assert.equal(calls[0].url.searchParams.get('q'), 'hello')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer TOKEN')
})

test('search is cached, and very short queries do not call Spotify', async () => {
  const { client, calls } = setup([{ status: 200, body: { tracks: { items: [rawTrack('1')] } } }])
  await client.searchTracks('hello')
  await client.searchTracks('HELLO') // same query, different case -> cache hit
  assert.equal(calls.length, 1)
  assert.deepEqual(await client.searchTracks('h'), [])
  assert.equal(calls.length, 1)
})

test('429: waits for Retry-After and retries; gives up on long waits', async () => {
  const { client, sleeps } = setup([
    { status: 429, headers: { 'retry-after': '2' } },
    { status: 200, body: { devices: [{ id: 'd1', name: 'Kitchen', type: 'Speaker', is_active: true }] } },
  ])
  assert.deepEqual(await client.getDevices(), [{ id: 'd1', name: 'Kitchen', type: 'Speaker', isActive: true }])
  assert.deepEqual(sleeps, [2000])

  const { client: c2, sleeps: s2 } = setup([{ status: 429, headers: { 'retry-after': '60' } }])
  await assert.rejects(c2.getDevices(), (e) => e instanceof SpotifyApiError && e.status === 429 && e.retryAfterSec === 60)
  assert.deepEqual(s2, [])
})

test('errors carry status and Spotify reason', async () => {
  const { client } = setup([{ status: 404, body: { error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' } } }])
  await assert.rejects(client.transferPlayback('x'), (e) => e.status === 404 && e.reason === 'NO_ACTIVE_DEVICE')
})

test('playlist: create, add in chunks of 100 keeping the order, cover as base64', async () => {
  const { client, calls } = setup([
    { status: 201, body: { id: 'PL', uri: 'spotify:playlist:PL', external_urls: { spotify: 'https://open.spotify.com/playlist/PL' } } },
    { status: 201, body: {} }, { status: 201, body: {} },
    { status: 202 },
  ])
  const p = await client.createPlaylist('Name', 'desc')
  assert.deepEqual(p, { id: 'PL', url: 'https://open.spotify.com/playlist/PL', uri: 'spotify:playlist:PL' })
  assert.equal(calls[0].url.pathname, '/v1/me/playlists')

  const uris = Array.from({ length: 150 }, (_, i) => `spotify:track:${i}`)
  await client.addItems('PL', uris)
  assert.equal(calls[1].url.pathname, '/v1/playlists/PL/items')
  const first = JSON.parse(calls[1].init.body).uris
  const second = JSON.parse(calls[2].init.body).uris
  assert.equal(first.length, 100)
  assert.equal(second.length, 50)
  assert.equal(first[0], 'spotify:track:0')
  assert.equal(second[49], 'spotify:track:149')

  await client.uploadCover('PL', Buffer.from('jpegbytes'))
  assert.equal(calls[3].init.body, Buffer.from('jpegbytes').toString('base64'))
  assert.equal(calls[3].init.headers['Content-Type'], 'image/jpeg')
})

test('a cover over 256 KB is refused before calling Spotify', async () => {
  const { client, calls } = setup([])
  await assert.rejects(client.uploadCover('PL', Buffer.alloc(200 * 1024)), (e) => e.status === 413)
  assert.equal(calls.length, 0)
})

test('startPlaylist activates the device, turns shuffle and repeat off, then plays from the start', async () => {
  const { client, calls } = setup([{ status: 204 }, { status: 204 }, { status: 204 }, { status: 204 }])
  await client.startPlaylist('dev1', 'PL')
  assert.deepEqual(calls.map((c) => c.url.pathname), ['/v1/me/player', '/v1/me/player/shuffle', '/v1/me/player/repeat', '/v1/me/player/play'])
  assert.deepEqual(JSON.parse(calls[0].init.body), { device_ids: ['dev1'], play: false })
  assert.equal(calls[1].url.searchParams.get('state'), 'false')
  assert.equal(calls[2].url.searchParams.get('state'), 'off')
  assert.deepEqual(JSON.parse(calls[3].init.body), { context_uri: 'spotify:playlist:PL', offset: { position: 0 } })
})

test('startPlaylist still plays when the device refuses shuffle / repeat / activation', async () => {
  const refuse = { status: 403, body: { error: { message: 'Player command failed: Restriction violated', reason: 'UNKNOWN' } } }
  const { client, calls } = setup([refuse, refuse, refuse, { status: 204 }])
  const result = await client.startPlaylist('dev1', 'PL')
  assert.deepEqual(calls.map((c) => c.url.pathname).at(-1), '/v1/me/player/play')
  assert.deepEqual(result.notSet, ['activate the device', 'turn shuffle off', 'turn repeat off'])

  // ...but if "play" itself is refused, that is an error
  const { client: c2 } = setup([refuse, refuse, refuse, refuse])
  await assert.rejects(c2.startPlaylist('dev1', 'PL'), (e) => e.status === 403)
})

test('getNowPlaying maps the answer, and 204 means nothing is playing', async () => {
  const { client } = setup([
    { status: 200, body: { is_playing: true, progress_ms: 5000, item: { id: 't1', uri: 'spotify:track:t1', duration_ms: 180000 }, device: { id: 'd' }, context: { uri: 'spotify:playlist:PL' } } },
    { status: 204 },
  ])
  assert.deepEqual(await client.getNowPlaying(), {
    isPlaying: true, trackId: 't1', uri: 'spotify:track:t1', progressMs: 5000, durationMs: 180000, deviceId: 'd', contextUri: 'spotify:playlist:PL',
  })
  assert.equal(await client.getNowPlaying(), null)
})

test('setItems replaces with the first 100 (PUT) and appends the rest (POST)', async () => {
  const { client, calls } = setup([{ status: 201, body: {} }, { status: 201, body: {} }])
  const uris = Array.from({ length: 130 }, (_, i) => `spotify:track:${i}`)
  await client.setItems('PL', uris)
  assert.deepEqual(calls.map((c) => c.init.method), ['PUT', 'POST'])
  assert.equal(JSON.parse(calls[0].init.body).uris.length, 100)
  assert.equal(JSON.parse(calls[1].init.body).uris[0], 'spotify:track:100')
})

test('skipNext and pause target the given device', async () => {
  const { client, calls } = setup([{ status: 204 }, { status: 204 }])
  await client.skipNext('dev1')
  await client.pause('dev1')
  assert.deepEqual(calls.map((c) => [c.init.method, c.url.pathname, c.url.searchParams.get('device_id')]), [
    ['POST', '/v1/me/player/next', 'dev1'],
    ['PUT', '/v1/me/player/pause', 'dev1'],
  ])
})
