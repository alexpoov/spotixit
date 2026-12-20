// server/src/routes/rooms.test.js
// Integration tests: a real Express app on a random port, an in-memory database,
// and real HTTP requests made with fetch. Spotify is not involved at all.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { openDatabase } from '../db/index.js'
import { loadConfig } from '../config.js'
import { createApp } from '../app.js'
import { createHostSession, HOST_COOKIE } from '../auth/hostSession.js'
import { createRateLimiter } from '../middleware/rateLimit.js'

const config = loadConfig({
  SPOTIFY_CLIENT_ID: 'cid', SPOTIFY_CLIENT_SECRET: 's', SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:3000/cb',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  AVATARS_DIR: '/nonexistent', // -> the built-in emoji avatars
})

/** Starts the app; returns helpers. Call `close()` at the end of each test. */
async function start({ joinLimiter } = {}) {
  const db = openDatabase(':memory:')
  db.prepare('INSERT INTO spotify_accounts VALUES (?, ?, ?, ?, ?)').run('host1', 'Host One', 'x', 'y', 0)
  const hostCookie = `${HOST_COOKIE}=${createHostSession(db, 'host1')}`

  const { app } = createApp({ db, config, joinLimiter })
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function call(method, path, { body, token, cookie } = {}) {
    const headers = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    if (cookie) headers.Cookie = cookie
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  const createRoom = (extra = {}) => call('POST', '/api/rooms', {
    cookie: hostCookie,
    body: { songsPerPlayer: 3, nickname: 'Host', playlistName: 'Test mix', ...extra },
  })

  return { db, base, call, createRoom, hostCookie, close: () => { server.closeAllConnections(); server.close() } }
}

test('creating a room needs the host login and valid settings', async () => {
  const t = await start()
  try {
    assert.equal((await t.call('POST', '/api/rooms', { body: { songsPerPlayer: 3, nickname: 'H' } })).status, 401)
    assert.equal((await t.createRoom({ songsPerPlayer: 0 })).status, 400)
    assert.equal((await t.createRoom({ nickname: '   ' })).status, 400)
    assert.equal((await t.createRoom({ avatar: 'not-an-avatar' })).status, 400)
    assert.equal((await t.createRoom({ playlistName: '   ' })).status, 400) // the playlist name is required

    const ok = await t.createRoom({ showCover: false })
    assert.equal(ok.status, 201)
    assert.match(ok.body.state.code, /^[A-HJ-NP-Z]{4}$/)
    assert.equal(ok.body.state.status, 'lobby')
    assert.equal(ok.body.state.settings.showCover, false)
    assert.equal(ok.body.state.settings.songsPerPlayer, 3)
    assert.deepEqual(ok.body.state.players.map((p) => [p.nickname, p.isHost]), [['Host', true]])
    assert.ok(ok.body.token.length > 30)
  } finally { t.close() }
})

test('the Host does not have to choose a name or icon: the Spotify name and a random icon are used', async () => {
  const t = await start()
  try {
    const bare = await t.call('POST', '/api/rooms', { cookie: t.hostCookie, body: { songsPerPlayer: 3, playlistName: 'Mix' } })
    assert.equal(bare.status, 201)
    const me = bare.body.state.players[0]
    assert.equal(me.nickname, 'Host One') // the display name of the Spotify account
    const avatars = (await t.call('GET', '/api/avatars')).body.avatars
    assert.ok(avatars.includes(me.avatar))

    // a very long Spotify name is cut to the allowed length
    t.db.prepare('UPDATE spotify_accounts SET display_name = ?').run('x'.repeat(40))
    const long = await t.call('POST', '/api/rooms', { cookie: t.hostCookie, body: { songsPerPlayer: 3, playlistName: 'Mix' } })
    assert.equal([...long.body.state.players[0].nickname].length, 24)
  } finally { t.close() }
})

test('players join with the code; bad codes, duplicate nicknames and started games are refused', async () => {
  const t = await start()
  try {
    const { body: { state: { code } } } = await t.createRoom()

    const ann = await t.call('POST', '/api/rooms/join', { body: { code: code.toLowerCase(), nickname: ' Ann ' } })
    assert.equal(ann.status, 201)
    assert.equal(ann.body.state.players.length, 2)
    assert.equal(ann.body.state.players[1].nickname, 'Ann') // trimmed
    assert.ok(ann.body.state.players[1].avatar) // a random one was assigned

    assert.equal((await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'ANN' } })).status, 409)
    assert.equal((await t.call('POST', '/api/rooms/join', { body: { code: 'ZZZZ', nickname: 'Bob' } })).status, 404)
    assert.equal((await t.call('POST', '/api/rooms/join', { body: { code: 'nope', nickname: 'Bob' } })).status, 404)
    assert.equal((await t.call('POST', '/api/rooms/join', { body: { code, nickname: '' } })).status, 400)
    assert.equal((await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'x'.repeat(25) } })).status, 400)

    // emoji count as one character each
    assert.equal((await t.call('POST', '/api/rooms/join', { body: { code, nickname: '🎵'.repeat(24) } })).status, 201)

    // the state a player gets never contains tokens
    assert.ok(!JSON.stringify(ann.body.state).includes('token'))
  } finally { t.close() }
})

test('/me restores the session after a refresh; unknown tokens get 401', async () => {
  const t = await start()
  try {
    const created = await t.createRoom()
    const me = await t.call('GET', '/api/rooms/me', { token: created.body.token })
    assert.equal(me.status, 200)
    assert.equal(me.body.me.isHost, true)
    assert.equal(me.body.state.code, created.body.state.code)
    assert.equal((await t.call('GET', '/api/rooms/me', { token: 'nope' })).status, 401)
  } finally { t.close() }
})

test('only the host can start, and only with enough players', async () => {
  const t = await start()
  try {
    const host = await t.createRoom()
    const code = host.body.state.code
    const ann = await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'Ann' } })

    assert.equal((await t.call('POST', '/api/rooms/start', { token: ann.body.token })).status, 403)
    assert.equal((await t.call('POST', '/api/rooms/start', { token: host.body.token })).status, 409) // 2 players, 3 needed

    await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'Bob' } })
    assert.equal((await t.call('POST', '/api/rooms/start', { token: host.body.token })).status, 200)
    assert.equal((await t.call('GET', '/api/rooms/me', { token: host.body.token })).body.state.status, 'picking')

    // a started game cannot be joined or started again
    assert.equal((await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'Late' } })).status, 409)
    assert.equal((await t.call('POST', '/api/rooms/start', { token: host.body.token })).status, 409)
  } finally { t.close() }
})

test('leaving: a player just leaves, when the host leaves the room is gone', async () => {
  const t = await start()
  try {
    const host = await t.createRoom()
    const code = host.body.state.code
    const ann = await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'Ann' } })

    assert.equal((await t.call('POST', '/api/rooms/leave', { token: ann.body.token })).status, 200)
    assert.equal((await t.call('GET', '/api/rooms/me', { token: host.body.token })).body.state.players.length, 1)
    assert.equal((await t.call('GET', '/api/rooms/me', { token: ann.body.token })).status, 401)

    await t.call('POST', '/api/rooms/leave', { token: host.body.token })
    assert.equal((await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'Cy' } })).status, 404)
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM players').get().n, 0)
  } finally { t.close() }
})

test('a new room of the same host replaces his old lobby', async () => {
  const t = await start()
  try {
    const first = await t.createRoom()
    const second = await t.createRoom()
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 1)
    assert.notEqual(first.body.state.code, undefined)
    assert.equal((await t.call('GET', '/api/rooms/me', { token: first.body.token })).status, 401)
    assert.equal((await t.call('GET', '/api/rooms/me', { token: second.body.token })).status, 200)
  } finally { t.close() }
})

test('join attempts are rate limited', async () => {
  const t = await start({ joinLimiter: createRateLimiter({ windowMs: 60_000, max: 3 }) })
  try {
    const codes = []
    for (let i = 0; i < 4; i++) codes.push((await t.call('POST', '/api/rooms/join', { body: { code: 'ZZZZ', nickname: 'x' } })).status)
    assert.deepEqual(codes, [404, 404, 404, 429])
  } finally { t.close() }
})

// Reads Server-Sent Events from a fetch response and gives them one by one.
async function openStream(base, token) {
  const controller = new AbortController()
  const res = await fetch(`${base}/api/rooms/events`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /text\/event-stream/)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  return {
    async next() {
      while (!buffer.includes('\n\n')) {
        const { value, done } = await reader.read()
        if (done) return null
        buffer += decoder.decode(value, { stream: true })
      }
      const i = buffer.indexOf('\n\n')
      const block = buffer.slice(0, i)
      buffer = buffer.slice(i + 2)
      const event = /^event: (.*)$/m.exec(block)?.[1]
      const data = /^data: (.*)$/m.exec(block)?.[1]
      return { event, data: data ? JSON.parse(data) : null }
    },
    close: () => controller.abort(),
  }
}

test('the live stream sends the full state on connect and after every change', async () => {
  const t = await start()
  try {
    const host = await t.createRoom()
    const code = host.body.state.code
    const stream = await openStream(t.base, host.body.token)

    const first = await stream.next()
    assert.equal(first.event, 'state')
    assert.equal(first.data.players.length, 1)
    assert.equal(first.data.players[0].online, true) // the host's own connection counts

    await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'Ann' } })
    const second = await stream.next()
    assert.equal(second.data.players.length, 2)
    assert.equal(second.data.players[1].online, false) // Ann has no stream open

    await t.call('POST', '/api/rooms/leave', { token: host.body.token })
    const last = await stream.next()
    assert.equal(last.event, 'closed')
    stream.close()
  } finally { t.close() }
})

test('/api/auth/me returns the logged-in host (regression: req.host is read-only in Express 5)', async () => {
  const t = await start()
  try {
    assert.equal((await t.call('GET', '/api/auth/me')).status, 401)
    const me = await t.call('GET', '/api/auth/me', { cookie: t.hostCookie })
    assert.equal(me.status, 200)
    assert.equal(me.body.displayName, 'Host One')
  } finally { t.close() }
})

test('a player can change their own nickname and icon in the lobby, and everybody sees it; after Start it is locked', async () => {
  const t = await start()
  try {
    const host = (await t.createRoom()).body
    const code = host.state.code
    const ann = (await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'Ann' } })).body
    const bob = (await t.call('POST', '/api/rooms/join', { body: { code, nickname: 'Bob' } })).body
    const avatars = (await t.call('GET', '/api/avatars')).body.avatars

    // each change is accepted on its own: only the nickname, only the icon, or both
    const renamed = await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { nickname: '  Anna   K ' } })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.body.me.nickname, 'Anna K') // trimmed, spaces squeezed
    assert.equal(renamed.body.me.avatar, ann.state.players.find((p) => p.id === ann.playerId).avatar) // untouched
    const newIcon = avatars.find((a) => a !== renamed.body.me.avatar)
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { avatar: newIcon } })).status, 200)

    // everybody sees it in the player list
    const seenByBob = (await t.call('GET', '/api/rooms/me', { token: bob.token })).body.state.players.find((p) => p.id === ann.playerId)
    assert.deepEqual([seenByBob.nickname, seenByBob.avatar], ['Anna K', newIcon])

    // the same name with other letters is fine for yourself, a taken one (any case) is not
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { nickname: 'anna k' } })).status, 200)
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { nickname: 'BOB' } })).status, 409)
    // invalid input
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { nickname: '   ' } })).status, 400)
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { nickname: 'x'.repeat(25) } })).status, 400)
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { avatar: 'nope' } })).status, 400)
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { avatar: '' } })).status, 400)
    assert.equal((await t.call('PATCH', '/api/rooms/me')).status, 401) // needs a login
    // a player cannot change somebody else: the route only knows "me"
    assert.equal(t.db.prepare("SELECT nickname FROM players WHERE id = ?").get(bob.playerId).nickname, 'Bob')

    // the Host is a player too
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: host.token, body: { nickname: 'DJ Host' } })).status, 200)

    // Start is the point of no return
    assert.equal((await t.call('POST', '/api/rooms/start', { token: host.token })).status, 200)
    const late = await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { nickname: 'Too late' } })
    assert.equal(late.status, 409)
    assert.match(late.body.error, /locked/)
    assert.equal(t.db.prepare('SELECT nickname FROM players WHERE id = ?').get(ann.playerId).nickname, 'anna k')
  } finally { t.close() }
})

test('profile edits are rate limited per player, not per address', async () => {
  const t = await start()
  try {
    const host = (await t.createRoom()).body
    const ann = (await t.call('POST', '/api/rooms/join', { body: { code: host.state.code, nickname: 'Ann' } })).body
    let last
    for (let i = 0; i < 61; i++) last = await t.call('PATCH', '/api/rooms/me', { token: ann.token, body: { nickname: `Ann${i % 5}` } })
    assert.equal(last.status, 429)
    // the Host shares the address with Ann, but has an allowance of his own
    assert.equal((await t.call('PATCH', '/api/rooms/me', { token: host.token, body: { nickname: 'Hostess' } })).status, 200)
  } finally { t.close() }
})
