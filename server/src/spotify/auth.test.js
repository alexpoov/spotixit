// server/src/spotify/auth.test.js
// Spotify is replaced by a fake `fetch`, so these tests never touch the network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { openDatabase } from '../db/index.js'
import { decrypt } from '../auth/crypto.js'
import { loadConfig } from '../config.js'
import { buildAuthorizeUrl, saveTokens, getValidAccessToken, exchangeCode, SpotifyAuthError } from './auth.js'

const config = loadConfig({
  SPOTIFY_CLIENT_ID: 'cid',
  SPOTIFY_CLIENT_SECRET: 'csecret',
  SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:3000/api/auth/callback',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
})

// a fake fetch that records calls and answers with the given JSON
function fakeFetch(status, body) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    return { ok: status >= 200 && status < 300, status, json: async () => body }
  }
  fn.calls = calls
  return fn
}

test('config refuses missing variables and a bad key (and names them)', () => {
  assert.throws(() => loadConfig({}), /SPOTIFY_CLIENT_ID.*TOKEN_ENCRYPTION_KEY/)
  assert.throws(() => loadConfig({
    SPOTIFY_CLIENT_ID: 'a', SPOTIFY_CLIENT_SECRET: 'b', SPOTIFY_REDIRECT_URI: 'c', TOKEN_ENCRYPTION_KEY: 'short',
  }), /64 hex/)
})

test('authorize url has the client id, scopes, redirect uri and state - but no secret', () => {
  const url = new URL(buildAuthorizeUrl(config, 'STATE123'))
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize')
  assert.equal(url.searchParams.get('client_id'), 'cid')
  assert.equal(url.searchParams.get('state'), 'STATE123')
  assert.equal(url.searchParams.get('redirect_uri'), config.spotify.redirectUri)
  assert.match(url.searchParams.get('scope'), /user-modify-playback-state/)
  assert.ok(!url.toString().includes('csecret'))
})

test('exchangeCode sends the secret in the Authorization header and throws on errors', async () => {
  const ok = fakeFetch(200, { access_token: 'a', refresh_token: 'r', expires_in: 3600 })
  await exchangeCode(config, 'CODE', ok)
  assert.match(ok.calls[0].init.headers.Authorization, /^Basic /)
  assert.equal(ok.calls[0].init.body.get('code'), 'CODE')

  await assert.rejects(exchangeCode(config, 'BAD', fakeFetch(400, { error: 'invalid_grant' })), SpotifyAuthError)
})

test('tokens are stored encrypted', () => {
  const db = openDatabase(':memory:')
  saveTokens(db, config, { hostSpotifyId: 'h', displayName: 'Host', accessToken: 'ACCESS', refreshToken: 'REFRESH', expiresInSec: 3600 })
  const row = db.prepare('SELECT * FROM spotify_accounts').get()
  assert.ok(!row.access_token_enc.includes('ACCESS'))
  assert.ok(!row.refresh_token_enc.includes('REFRESH'))
  assert.equal(decrypt(row.refresh_token_enc, config.encryptionKey), 'REFRESH')
})

test('a fresh token is reused, an expiring one is refreshed (and the old refresh token is kept)', async () => {
  const db = openDatabase(':memory:')
  const t0 = 1_000_000
  saveTokens(db, config, { hostSpotifyId: 'h', displayName: 'Host', accessToken: 'OLD', refreshToken: 'REFRESH', expiresInSec: 3600 }, t0)

  const never = fakeFetch(500, {})
  assert.equal(await getValidAccessToken(db, config, 'h', { fetchFn: never, now: () => t0 + 1000 }), 'OLD')
  assert.equal(never.calls.length, 0) // no network call needed

  const refresh = fakeFetch(200, { access_token: 'NEW', expires_in: 3600 }) // no refresh_token in the answer
  const later = t0 + 3600 * 1000 - 30_000 // 30 s before expiry: inside the 60 s safety margin
  assert.equal(await getValidAccessToken(db, config, 'h', { fetchFn: refresh, now: () => later }), 'NEW')
  assert.equal(refresh.calls[0].init.body.get('refresh_token'), 'REFRESH')
  const row = db.prepare('SELECT * FROM spotify_accounts').get()
  assert.equal(decrypt(row.refresh_token_enc, config.encryptionKey), 'REFRESH')
})

test('two parallel requests share one refresh call', async () => {
  const db = openDatabase(':memory:')
  saveTokens(db, config, { hostSpotifyId: 'h', displayName: 'Host', accessToken: 'OLD', refreshToken: 'R', expiresInSec: 0 }, 0)
  const refresh = fakeFetch(200, { access_token: 'NEW', expires_in: 3600 })
  const [a, b] = await Promise.all([
    getValidAccessToken(db, config, 'h', { fetchFn: refresh, now: () => 10 }),
    getValidAccessToken(db, config, 'h', { fetchFn: refresh, now: () => 10 }),
  ])
  assert.equal(a, 'NEW')
  assert.equal(b, 'NEW')
  assert.equal(refresh.calls.length, 1)
})

test('an unknown host is rejected', async () => {
  const db = openDatabase(':memory:')
  await assert.rejects(getValidAccessToken(db, config, 'nobody'), SpotifyAuthError)
})
