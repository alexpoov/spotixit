// server/src/game/engine.test.js
// The game phase, end to end over HTTP, with a fake Spotify and a fake clock.
// The fake clock lets a test "wait" 3 minutes in no time; timers are switched off
// and the test calls tick() itself, exactly like the poller would.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { openDatabase } from '../db/index.js'
import { loadConfig } from '../config.js'
import { createApp } from '../app.js'
import { generatePlayerToken, hashToken } from '../auth/playerToken.js'
import { SpotifyApiError } from '../spotify/api.js'

const config = loadConfig({
  SPOTIFY_CLIENT_ID: 'cid', SPOTIFY_CLIENT_SECRET: 's', SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:3000/cb',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('hex'), AVATARS_DIR: '/nonexistent',
})

const SONG_MS = 200_000

/**
 * A room that is already in the 'playing' status: a Host ("H") and two players
 * ("A", "B"), `songsPer` songs each, songs in a fixed play order:
 *   H1, A1, B1, H2, A2, B2 ...
 */
async function start({ songsPer = 2, show = [1, 1, 1], startedMusic = false } = {}) {
  const db = openDatabase(':memory:')
  const clock = { t: 1_000_000 }
  const nowMs = Date.now()

  db.prepare('INSERT INTO spotify_accounts VALUES (?, ?, ?, ?, ?)').run('host1', 'Host One', 'x', 'y', 0)
  const roomId = db.prepare(`
    INSERT INTO rooms (code, host_spotify_id, status, songs_per_player, show_title, show_artist, show_cover,
                       playlist_name, playlist_id, playlist_url, created_at, last_activity, playback_started_at, device_id)
    VALUES ('ABCD', 'host1', 'playing', ?, ?, ?, ?, 'Mix', 'PL', 'https://open.spotify.com/playlist/PL', ?, ?, ?, ?)`)
    .run(songsPer, ...show, nowMs, nowMs, startedMusic ? clock.t : null, startedMusic ? 'dev1' : null).lastInsertRowid

  const names = ['H', 'A', 'B']
  const players = {}
  for (const [i, name] of names.entries()) {
    const token = generatePlayerToken()
    const id = Number(db.prepare('INSERT INTO players (room_id, token_hash, nickname, is_host, locked, joined_at) VALUES (?, ?, ?, ?, 1, ?)')
      .run(roomId, hashToken(token), name, i === 0 ? 1 : 0, nowMs).lastInsertRowid)
    players[name] = { id, token }
  }
  let position = 0
  const songs = {}
  for (let k = 1; k <= songsPer; k++) {
    for (const name of names) {
      const trackId = `${name}${k}`
      db.prepare('INSERT INTO songs (room_id, player_id, spotify_track_id, uri, title, artist, album_art, duration_ms, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(roomId, players[name].id, trackId, `spotify:track:${trackId}`, `Title ${trackId}`, `Artist ${trackId}`, `art-${trackId}`, SONG_MS, position++)
      songs[trackId] = trackId
    }
  }

  // ---- fake Spotify ----
  const spotify = {
    nowPlaying: null, calls: [], startError: null,
    getDevices: async () => [{ id: 'dev1', name: 'Kitchen', type: 'Speaker', isActive: true }],
    startPlaylist: async (...args) => { spotify.calls.push(['startPlaylist', ...args]); if (spotify.startError) throw spotify.startError },
    skipNext: async (...args) => { spotify.calls.push(['skipNext', ...args]) },
    pause: async (...args) => { spotify.calls.push(['pause', ...args]) },
    getNowPlaying: async () => spotify.nowPlaying,
  }
  /** Pretend that Spotify plays `trackId`, `progressMs` into the song. */
  spotify.play = (trackId, progressMs = 0, isPlaying = true) => {
    spotify.nowPlaying = { isPlaying, trackId, uri: `spotify:track:${trackId}`, progressMs, durationMs: SONG_MS, deviceId: 'dev1', contextUri: 'spotify:playlist:PL' }
  }

  const { app, engine } = createApp({ db, config, getSpotify: () => spotify, now: () => clock.t, autoTimers: false })
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}`
  async function call(method, path, { body, token } = {}) {
    const headers = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  return {
    db, clock, spotify, engine, players, roomId,
    call,
    state: async (who) => (await call('GET', '/api/rooms/me', { token: players[who].token })).body.state,
    vote: (who, forWho) => call('POST', '/api/game/vote', { token: players[who].token, body: { votedForId: players[forWho].id } }),
    close: () => { engine.stopAll(); server.closeAllConnections(); server.close() },
  }
}

test('the Host starts the music on a device; others cannot; it needs a reachable device', async () => {
  const t = await start()
  try {
    assert.equal((await t.state('A')).game.phase, 'setup')
    assert.equal((await t.call('GET', '/api/game/devices', { token: t.players.A.token })).status, 403)
    assert.equal((await t.call('GET', '/api/game/devices', { token: t.players.H.token })).body.devices[0].name, 'Kitchen')

    assert.equal((await t.call('POST', '/api/game/start', { token: t.players.A.token, body: { deviceId: 'dev1' } })).status, 403)
    assert.equal((await t.call('POST', '/api/game/start', { token: t.players.H.token, body: {} })).status, 400)

    t.spotify.startError = new SpotifyApiError(404, 'No active device', { reason: 'NO_ACTIVE_DEVICE' })
    const refused = await t.call('POST', '/api/game/start', { token: t.players.H.token, body: { deviceId: 'dev1' } })
    assert.equal(refused.status, 409)
    assert.match(refused.body.error, /Open Spotify/)
    assert.equal((await t.state('A')).game.phase, 'setup') // nothing changed

    // a 403 is NOT automatically "no Premium": Spotify's own words are shown
    t.spotify.startError = new SpotifyApiError(403, 'Player command failed: Restriction violated', { reason: 'UNKNOWN' })
    const restricted = await t.call('POST', '/api/game/start', { token: t.players.H.token, body: { deviceId: 'dev1' } })
    assert.equal(restricted.status, 409)
    assert.match(restricted.body.error, /Restriction violated/)
    t.spotify.startError = new SpotifyApiError(403, 'Premium required', { reason: 'PREMIUM_REQUIRED' })
    assert.match((await t.call('POST', '/api/game/start', { token: t.players.H.token, body: { deviceId: 'dev1' } })).body.error, /Premium/)

    t.spotify.startError = null
    assert.equal((await t.call('POST', '/api/game/start', { token: t.players.H.token, body: { deviceId: 'dev1' } })).status, 200)
    assert.deepEqual(t.spotify.calls.at(-1), ['startPlaylist', 'dev1', 'PL'])
    assert.equal((await t.state('A')).game.phase, 'waiting')
    assert.equal((await t.call('POST', '/api/game/start', { token: t.players.H.token, body: { deviceId: 'dev1' } })).status, 409) // only once
  } finally { t.close() }
})

test('a new song starts a round; the deadline is the song end minus 10 s, whatever the poll delay', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.play('A1', 5_000) // the poll saw the song 5 s after it began
    await t.engine.tick(t.roomId)

    const g = (await t.state('B')).game
    assert.equal(g.phase, 'voting')
    assert.equal(g.round.number, 1)
    assert.equal(g.totalRounds, 6)
    // song began at clock - 5 s, so it ends at clock - 5 s + 200 s; voting ends 10 s earlier
    assert.equal(g.round.deadlineAt, t.clock.t - 5_000 + SONG_MS - 10_000)
    assert.equal(g.serverNow, t.clock.t)

    // the same song seen again: no second round
    t.clock.t += 5_000
    await t.engine.tick(t.roomId)
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM rounds').get().n, 1)

    // a track that is not ours (an ad, another playlist) is ignored
    t.spotify.play('SOMETHING_ELSE')
    await t.engine.tick(t.roomId)
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM rounds').get().n, 1)
  } finally { t.close() }
})

test('a round picked up very late still gives players a few seconds to vote', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.play('A1', 195_000) // only 5 s left of the song
    await t.engine.tick(t.roomId)
    const g = (await t.state('B')).game
    assert.equal(g.round.deadlineAt, t.clock.t + 8_000)
  } finally { t.close() }
})

test('privacy: nobody learns who added the song before the reveal, except the author', async () => {
  const t = await start({ startedMusic: true, show: [0, 1, 0] }) // title and cover hidden, artist shown
  try {
    t.spotify.play('A1')
    await t.engine.tick(t.roomId)

    const forB = await t.state('B')
    const json = JSON.stringify(forB)
    assert.equal(forB.you.isAuthor, false)
    assert.equal(forB.game.reveal, null)
    assert.ok(!json.includes('authorId'))
    assert.ok(!json.includes('Title A1')) // hidden by the host's settings
    assert.ok(!json.includes('art-A1'))
    assert.deepEqual(forB.game.round.song, { title: null, artist: 'Artist A1', albumArt: null })

    assert.equal((await t.state('A')).you.isAuthor, true) // the author knows
    assert.equal((await t.state('H')).you.isAuthor, false)
  } finally { t.close() }
})

test('voting rules: no author vote, no self vote, no unknown player, changeable, closed after the deadline', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.play('A1')
    await t.engine.tick(t.roomId)

    assert.equal((await t.vote('A', 'H')).status, 409) // A added the song
    assert.equal((await t.vote('B', 'B')).status, 400)
    assert.equal((await t.call('POST', '/api/game/vote', { token: t.players.B.token, body: { votedForId: 9999 } })).status, 400)
    assert.equal((await t.call('POST', '/api/game/vote', { token: t.players.B.token, body: {} })).status, 400)
    assert.equal((await t.call('POST', '/api/game/vote', { body: { votedForId: 1 } })).status, 401)

    assert.equal((await t.vote('B', 'H')).status, 200)
    let b = await t.state('B')
    assert.equal(b.you.vote, t.players.H.id)
    assert.deepEqual(b.game.round.voted, [t.players.B.id])
    assert.equal((await t.state('H')).you.vote, null) // somebody else's vote is not visible

    assert.equal((await t.vote('B', 'A')).status, 200) // changed their mind
    b = await t.state('B')
    assert.equal(b.you.vote, t.players.A.id)
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM votes').get().n, 1) // replaced, not added

    t.clock.t = b.game.round.deadlineAt // the deadline has come
    assert.equal((await t.vote('H', 'A')).status, 409)
  } finally { t.close() }
})

test('votes are counted only at the deadline, even when everybody has voted: points, reveal and standing', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.play('A1')
    await t.engine.tick(t.roomId)

    await t.vote('H', 'A') // right
    await t.vote('B', 'H') // wrong
    assert.equal((await t.state('B')).game.phase, 'voting') // everybody voted, but the round stays open
    assert.equal((await t.vote('B', 'A')).status, 200)      // ...so a vote can still be changed
    await t.vote('B', 'H')

    t.clock.t += SONG_MS - 10_000 // the deadline
    await t.engine.tick(t.roomId)

    const g = (await t.state('B')).game
    assert.equal(g.phase, 'reveal')
    assert.equal(g.round, null)
    assert.equal(g.reveal.authorId, t.players.A.id)
    assert.equal(g.reveal.outcome, 'mixed')
    assert.equal(g.reveal.song.title, 'Title A1') // the reveal shows everything, hidden or not
    assert.deepEqual(g.reveal.points, { [t.players.H.id]: 3, [t.players.A.id]: 3, [t.players.B.id]: 0 })
    assert.deepEqual(g.reveal.votes.map((v) => [v.voterId, v.votedForId]).sort(), [
      [t.players.H.id, t.players.A.id], [t.players.B.id, t.players.H.id],
    ].sort())
    assert.deepEqual(g.standing.map((s) => [s.playerId, s.points]), [
      [t.players.H.id, 3], [t.players.A.id, 3], [t.players.B.id, 0],
    ])
  } finally { t.close() }
})

test('everybody guessed right: the author gets 0 and the others 2', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.play('A1')
    await t.engine.tick(t.roomId)
    await t.vote('H', 'A')
    await t.vote('B', 'A')
    t.clock.t += SONG_MS - 10_000
    await t.engine.tick(t.roomId)
    const reveal = (await t.state('H')).game.reveal
    assert.equal(reveal.outcome, 'all')
    assert.deepEqual(reveal.points, { [t.players.H.id]: 2, [t.players.A.id]: 0, [t.players.B.id]: 2 })
  } finally { t.close() }
})

test('the deadline closes the round: whoever did not vote gets nothing', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.play('A1')
    await t.engine.tick(t.roomId)
    await t.vote('H', 'A') // right; B stays silent

    t.clock.t += SONG_MS - 5_000 // the deadline passed
    await t.engine.tick(t.roomId)
    const reveal = (await t.state('B')).game.reveal
    assert.equal(reveal.outcome, 'mixed')
    assert.deepEqual(reveal.points, { [t.players.H.id]: 3, [t.players.A.id]: 3, [t.players.B.id]: 0 })
  } finally { t.close() }
})

test('the next song closes the open round (nobody voted) and starts the next one', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.play('H1')
    await t.engine.tick(t.roomId)
    t.clock.t += 60_000
    t.spotify.play('A1') // the Host skipped ahead
    await t.engine.tick(t.roomId)

    const g = (await t.state('B')).game
    assert.equal(g.phase, 'voting')
    assert.equal(g.round.number, 2)
    const first = t.db.prepare('SELECT closed, outcome FROM rounds WHERE number = 1').get()
    assert.deepEqual({ ...first }, { closed: 1, outcome: 'none' })
  } finally { t.close() }
})

test('paused music is reported to everybody and cleared when it resumes', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.play('A1', 1000, false)
    await t.engine.tick(t.roomId)
    assert.equal((await t.state('B')).game.paused, true)
    t.spotify.nowPlaying = null // Spotify stopped completely
    await t.engine.tick(t.roomId)
    assert.equal((await t.state('B')).game.paused, true)
    t.spotify.play('A1', 2000, true)
    await t.engine.tick(t.roomId)
    assert.equal((await t.state('B')).game.paused, false)
  } finally { t.close() }
})

test('a Spotify error while polling does not break the game', async () => {
  const t = await start({ startedMusic: true })
  try {
    t.spotify.getNowPlaying = async () => { throw new SpotifyApiError(429, 'slow down') }
    await t.engine.tick(t.roomId) // must not throw
    assert.equal((await t.state('B')).game.phase, 'waiting')
  } finally { t.close() }
})

test('the game finishes after the last song has ended', async () => {
  const t = await start({ songsPer: 1, startedMusic: true }) // 3 songs: H1, A1, B1
  try {
    for (const id of ['H1', 'A1', 'B1']) {
      t.spotify.play(id)
      await t.engine.tick(t.roomId)
      const author = id[0]
      for (const voter of ['H', 'A', 'B'].filter((n) => n !== author)) await t.vote(voter, author)
      t.clock.t += SONG_MS - 10_000 // the voting deadline: the round closes
      await t.engine.tick(t.roomId)
      if (id !== 'B1') t.clock.t += 10_000 // this song ends, the next one begins
    }
    // the last round is closed, but its song is still playing (10 s left)
    assert.equal((await t.state('A')).status, 'playing')
    await t.engine.tick(t.roomId)
    assert.equal((await t.state('A')).status, 'playing')

    t.clock.t += 10_000 // the last song ends
    await t.engine.tick(t.roomId)
    const s = await t.state('A')
    assert.equal(s.status, 'finished')
    assert.equal(s.game.phase, 'finished')
    assert.equal(s.game.standing.length, 3)
    // everybody guessed right every time: the author gets 0, the two guessers 2 each. Over 3 rounds each player guessed twice = 4 points.
    assert.ok(s.game.standing.every((p) => p.points === 4))
    assert.ok(s.game.awards) // awards are sent with the finished game (none here: everybody was equally good)
    assert.deepEqual(s.game.awards.bestGuesser, [])
  } finally { t.close() }
})

test('the host can skip and end the game; others cannot', async () => {
  const t = await start({ startedMusic: true })
  try {
    assert.equal((await t.call('POST', '/api/game/next', { token: t.players.A.token })).status, 403)
    assert.equal((await t.call('POST', '/api/game/next', { token: t.players.H.token })).status, 200)
    assert.deepEqual(t.spotify.calls.at(-1), ['skipNext', 'dev1'])

    t.spotify.play('A1')
    await t.engine.tick(t.roomId) // a round is open

    assert.equal((await t.call('POST', '/api/game/end', { token: t.players.A.token })).status, 403)
    assert.equal((await t.call('POST', '/api/game/end', { token: t.players.H.token })).status, 200)
    const s = await t.state('A')
    assert.equal(s.status, 'finished')
    assert.equal(t.db.prepare('SELECT closed FROM rounds').get().closed, 1) // the open round was closed too
    assert.equal((await t.vote('B', 'H')).status, 409)
  } finally { t.close() }
})

test('"next song" is refused on the last song, and finishing pauses the music', async () => {
  const t = await start({ songsPer: 1, startedMusic: true }) // 3 songs
  try {
    t.spotify.play('H1')
    await t.engine.tick(t.roomId)
    assert.equal((await t.call('POST', '/api/game/next', { token: t.players.H.token })).status, 200) // not the last yet

    t.clock.t += 60_000
    t.spotify.play('A1')
    await t.engine.tick(t.roomId)
    t.clock.t += 60_000
    t.spotify.play('B1') // the last song
    await t.engine.tick(t.roomId)

    const refused = await t.call('POST', '/api/game/next', { token: t.players.H.token })
    assert.equal(refused.status, 409)
    assert.match(refused.body.error, /last song/)
    assert.equal(t.spotify.calls.filter((c) => c[0] === 'skipNext').length, 1) // Spotify was not asked again

    assert.equal((await t.call('POST', '/api/game/end', { token: t.players.H.token })).status, 200)
    await new Promise((resolve) => setImmediate(resolve)) // the pause is sent in the background
    assert.deepEqual(t.spotify.calls.at(-1), ['pause', 'dev1'])
  } finally { t.close() }
})

test('standing: "guessed" is counted, and breaks ties in points', async () => {
  const t = await start({ songsPer: 1, startedMusic: true })
  try {
    const closeRound = async () => { t.clock.t += SONG_MS - 10_000; await t.engine.tick(t.roomId) }

    // round 1, H's song: A guesses right, B is wrong -> mixed: H 3, A 3, B 0
    t.spotify.play('H1'); await t.engine.tick(t.roomId)
    await t.vote('A', 'H'); await t.vote('B', 'A')
    await closeRound(); t.clock.t += 10_000

    // round 2, B's song: nobody guesses right -> none: H 2, A 2 (B, the author, 0)
    t.spotify.play('B1'); await t.engine.tick(t.roomId)
    await t.vote('H', 'A'); await t.vote('A', 'H')
    await closeRound()

    // H and A both have 5 points. A guessed 1 song right, H none: A ranks first, although H joined first.
    const standing = (await t.state('B')).game.standing
    assert.deepEqual(standing.map((s) => [s.playerId, s.points, s.guessed]), [
      [t.players.A.id, 5, 1],
      [t.players.H.id, 5, 0],
      [t.players.B.id, 0, 0],
    ])
  } finally { t.close() }
})
