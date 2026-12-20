// server/src/routes/rooms.js
// Creating and joining rooms, the lobby, and the live event stream.
//
//   POST /api/rooms          Host creates a room (needs the host login cookie)
//   POST /api/rooms/join     anybody joins with the 4 letter code + a nickname
//   GET  /api/rooms/me       "who am I and what is my room?" (used after a page refresh)
//   GET  /api/rooms/events   the live stream of room state (SSE)
//   POST /api/rooms/start    Host: lobby -> song picking
//   POST /api/rooms/leave    leave the room (if the Host leaves, the room is closed)
//
// There is no room code in the URLs of the logged-in routes: the player's
// token already says which room they belong to.

import { Router } from 'express'
import { HttpError } from '../httpError.js'
import { generateUniqueRoomCode, normalizeRoomCode } from '../game/roomCode.js'
import { generatePlayerToken, hashToken } from '../auth/playerToken.js'
import { createPlayerAuth, requireHost, SESSION_TTL_MS } from '../auth/playerAuth.js'
import { createHostAuth } from '../auth/hostSession.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { isValidAvatar, randomAvatar } from '../game/avatars.js'
import { buildRoomState } from '../game/roomState.js'
import { MAX_NAME_LENGTH } from '../game/playlistNames.js'
import { listCovers } from '../game/cover.js'

const MAX_NICKNAME_LENGTH = 24


/** Nicknames are any text, just trimmed and not empty / too long. Length counts characters, not bytes (emoji!). */
function cleanNickname(input) {
  const nickname = String(input ?? '').trim().replace(/\s+/g, ' ')
  const length = [...nickname].length
  if (length < 1 || length > MAX_NICKNAME_LENGTH) {
    throw new HttpError(400, `nickname must be 1-${MAX_NICKNAME_LENGTH} characters`)
  }
  return nickname
}

/**
 * The Host no longer picks a name while setting up the room: the Spotify display name is
 * used (cut to the allowed length), and it can be changed in the lobby like everybody else's.
 */
function defaultNickname(displayName) {
  const name = String(displayName ?? '').trim().replace(/\s+/g, ' ')
  return [...name].slice(0, MAX_NICKNAME_LENGTH).join('') || 'Host'
}

function cleanInt(value, min, max, name) {
  const n = Number(value)
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${name} must be a whole number from ${min} to ${max}`)
  return n
}

export function createRoomsRouter({
  db, config, hub, now = () => Date.now(),
  joinLimiter = createRateLimiter({ windowMs: 60_000, max: 40 }),
  // Profile edits are counted per player (at a party everybody shares one IP address).
  profileLimiter = createRateLimiter({ windowMs: 60_000, max: 60, keyOf: (req) => `player:${req.player.id}` }),
}) {
  const router = Router()
  const hostAuth = createHostAuth(db)
  const playerAuth = createPlayerAuth(db)

  // ---- prepared statements: SQL compiled once and reused (faster, and safe from SQL injection) ----
  const q = {
    roomByCode: db.prepare('SELECT * FROM rooms WHERE code = ?'),
    codeTaken: db.prepare('SELECT 1 FROM rooms WHERE code = ?'),
    insertRoom: db.prepare(`
      INSERT INTO rooms (code, host_spotify_id, songs_per_player, show_title, show_artist, show_cover, playlist_name, cover_file, cover_seed, created_at, last_activity)
      VALUES (@code, @hostId, @songs, @showTitle, @showArtist, @showCover, @playlistName, @coverFile, @coverSeed, @now, @now)`),
    playerInRoom: db.prepare('SELECT id, is_host FROM players WHERE id = ? AND room_id = ?'),
    deleteHostLobbies: db.prepare("DELETE FROM rooms WHERE host_spotify_id = ? AND status = 'lobby'"),
    insertPlayer: db.prepare(`
      INSERT INTO players (room_id, token_hash, nickname, avatar, is_host, joined_at)
      VALUES (?, ?, ?, ?, ?, ?)`),
    countPlayers: db.prepare('SELECT COUNT(*) AS n FROM players WHERE room_id = ?'),
    deletePlayer: db.prepare('DELETE FROM players WHERE id = ?'),
    updateProfile: db.prepare('UPDATE players SET nickname = ?, avatar = ? WHERE id = ?'),
    deleteRoom: db.prepare('DELETE FROM rooms WHERE id = ?'),
    setStatus: db.prepare('UPDATE rooms SET status = ? WHERE id = ?'),
  }

  const stateOf = (roomId, viewerId = null) => buildRoomState(db, config, roomId, hub.isOnline, viewerId, now())

  /** Adds a player and returns { token, player id }. The raw token is returned once, only the hash is stored. */
  function addPlayer(roomId, nickname, avatar, isHost) {
    const token = generatePlayerToken()
    try {
      const info = q.insertPlayer.run(roomId, hashToken(token), nickname, avatar, isHost ? 1 : 0, Date.now())
      return { token, playerId: Number(info.lastInsertRowid) }
    } catch (err) {
      // The UNIQUE (room_id, nickname) rule in the database caught a duplicate.
      if (String(err.code).startsWith('SQLITE_CONSTRAINT')) throw new HttpError(409, 'this nickname is already taken in the room')
      throw err
    }
  }

  function cleanAvatar(value) {
    if (value === undefined || value === null || value === '') return randomAvatar(config.avatarsDir)
    if (!isValidAvatar(config.avatarsDir, value)) throw new HttpError(400, 'unknown avatar')
    return value
  }

  // Express 5 forwards errors thrown in (sync or async) handlers to the error handler in app.js.

  // ---- Host creates a room ----
  router.post('/', hostAuth, (req, res) => {
    const b = req.body ?? {}
    const songs = cleanInt(b.songsPerPlayer, 1, 20, 'songsPerPlayer')
    // Name and icon are optional here: the Spotify name and a random icon are the defaults.
    // (A name that is sent but blank, e.g. "   ", is still an error.)
    const nickname = b.nickname === undefined || b.nickname === '' ? defaultNickname(req.hostAccount.displayName) : cleanNickname(b.nickname)
    const avatar = cleanAvatar(b.avatar)

    // Playlist title: required (the dice on the form is only a helper). Cover: a template name, or none.
    const playlistName = [...String(b.playlistName ?? '').trim().replace(/\s+/g, ' ')].slice(0, MAX_NAME_LENGTH).join('')
    if (!playlistName) throw new HttpError(400, 'give the playlist a name')
    const coverFile = b.coverFile ? String(b.coverFile) : null
    if (coverFile && !listCovers(config.coversDir).includes(coverFile)) throw new HttpError(400, 'unknown cover')
    // The number that picks the style of an "Auto" cover; anything odd is ignored (the title decides then).
    const coverSeed = !coverFile && Number.isInteger(b.coverSeed) && b.coverSeed >= 0 && b.coverSeed <= 999999 ? b.coverSeed : null

    // A transaction makes the steps all-or-nothing.
    const created = db.transaction(() => {
      q.deleteHostLobbies.run(req.hostAccount.spotifyId) // a Host has one open lobby at a time
      const code = generateUniqueRoomCode((c) => !!q.codeTaken.get(c))
      const now = Date.now()
      const info = q.insertRoom.run({
        code, hostId: req.hostAccount.spotifyId, songs, now, playlistName, coverFile, coverSeed,
        showTitle: b.showTitle === false ? 0 : 1,
        showArtist: b.showArtist === false ? 0 : 1,
        showCover: b.showCover === false ? 0 : 1,
      })
      const roomId = Number(info.lastInsertRowid)
      return { roomId, ...addPlayer(roomId, nickname, avatar, true) }
    })()

    res.status(201).json({ token: created.token, playerId: created.playerId, state: stateOf(created.roomId, created.playerId) })
  })

  // ---- anybody joins ----
  router.post('/join', joinLimiter, (req, res) => {
    const code = normalizeRoomCode(req.body?.code)
    const room = code && q.roomByCode.get(code)
    // Same answer for "no such code" and "expired room": do not leak which codes exist.
    if (!room || Date.now() - room.last_activity > SESSION_TTL_MS) throw new HttpError(404, 'no game with this code')
    if (room.status !== 'lobby') throw new HttpError(409, 'this game has already started')
    if (q.countPlayers.get(room.id).n >= config.maxPlayers) throw new HttpError(409, 'the room is full')

    const nickname = cleanNickname(req.body?.nickname)
    const avatar = cleanAvatar(req.body?.avatar)
    const { token, playerId } = addPlayer(room.id, nickname, avatar, false)

    hub.publish(room.id)
    res.status(201).json({ token, playerId, state: stateOf(room.id, playerId) })
  })

  // ---- the routes below need a player token ----
  router.get('/me', playerAuth, (req, res) => {
    res.json({ me: { id: req.player.id, nickname: req.player.nickname, avatar: req.player.avatar, isHost: req.player.isHost }, state: stateOf(req.room.id, req.player.id) })
  })

  // A player changes THEIR OWN nickname and / or avatar while the room is still in the lobby.
  // There is no "save" step in the app: every change is sent at once, so this has to be cheap
  // and safe to call often. Once the Host presses Start the status is no longer 'lobby' and the
  // answer is 409: that is the moment names and icons are locked (the same idea as voting,
  // where the deadline is checked when the vote arrives, not when the screen was drawn).
  // The status is read from the database on every request, and the server handles one request
  // at a time, so "Start" and an edit can never be half applied.
  router.patch('/me', playerAuth, profileLimiter, (req, res) => {
    if (req.room.status !== 'lobby') throw new HttpError(409, 'names and icons are locked: the game has started')
    const b = req.body ?? {}
    const nickname = b.nickname === undefined ? req.player.nickname : cleanNickname(b.nickname)
    let avatar = req.player.avatar
    if (b.avatar !== undefined) {
      if (!b.avatar) throw new HttpError(400, 'unknown avatar') // "" means "random" when joining; changing needs a real choice
      avatar = cleanAvatar(b.avatar)
    }
    try {
      q.updateProfile.run(nickname, avatar, req.player.id)
    } catch (err) {
      // The UNIQUE (room_id, nickname) rule (not case sensitive) caught a clash with another player.
      if (String(err.code).startsWith('SQLITE_CONSTRAINT')) throw new HttpError(409, 'this nickname is already taken in the room')
      throw err
    }
    hub.publish(req.room.id) // everybody's player list updates at once
    res.json({ me: { id: req.player.id, nickname, avatar, isHost: req.player.isHost } })
  })

  router.get('/events', playerAuth, (req, res) => {
    hub.subscribe(req.room.id, req.player.id, req, res)
  })

  router.post('/start', playerAuth, requireHost, (req, res) => {
    if (req.room.status !== 'lobby') throw new HttpError(409, 'the game has already started')
    const { n } = q.countPlayers.get(req.room.id)
    if (n < config.minPlayers) throw new HttpError(409, `at least ${config.minPlayers} players are needed (now ${n})`)
    q.setStatus.run('picking', req.room.id)
    hub.publish(req.room.id)
    res.json({ ok: true })
  })

  // The Host removes somebody (a player who went home, or who never locks their songs).
  router.post('/players/:id/remove', playerAuth, requireHost, (req, res) => {
    if (!['lobby', 'picking'].includes(req.room.status)) throw new HttpError(409, 'players can only be removed before the game starts')
    const target = q.playerInRoom.get(Number(req.params.id), req.room.id) // same room only!
    if (!target) throw new HttpError(404, 'no such player')
    if (target.is_host) throw new HttpError(400, 'the host cannot be removed')

    hub.disconnectPlayer(req.room.id, target.id)
    q.deletePlayer.run(target.id) // cascades: their songs go too
    hub.publish(req.room.id)
    res.json({ ok: true })
  })

  router.post('/leave', playerAuth, (req, res) => {
    if (req.player.isHost) {
      // The Host is the owner of the game: when they leave, it ends for everybody.
      hub.closeRoom(req.room.id)
      q.deleteRoom.run(req.room.id) // cascades: players, songs, votes go too
    } else {
      q.deletePlayer.run(req.player.id)
      hub.publish(req.room.id)
    }
    res.json({ ok: true })
  })

  return router
}

export { HttpError }
