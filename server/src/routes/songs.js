// server/src/routes/songs.js
// Song picking: search, add, remove, lock.
//
//   GET    /api/songs/search?q=   search Spotify (through the Host's account)
//   GET    /api/songs/mine        my picks (nobody else's!)
//   POST   /api/songs             add a song  { trackId }
//   DELETE /api/songs/:id         remove one of my songs
//   POST   /api/songs/lock        I am satisfied (needs exactly N songs)
//   POST   /api/songs/unlock      I changed my mind (only until the playlist is made)
//
// Privacy rule: the server never tells anybody which songs another player
// picked - that is the whole game. The only thing others can learn is that a
// track is "taken" (somebody has it), because duplicates are not allowed.

import { Router } from 'express'
import { createPlayerAuth } from '../auth/playerAuth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { rememberTracks, lookupTrack } from '../spotify/trackIndex.js'
import { HttpError } from '../httpError.js'

export function createSongsRouter({ db, config, hub, getSpotify, searchLimiter }) {
  const router = Router()
  const playerAuth = createPlayerAuth(db)

  // Searches are limited per PLAYER (everybody at a party shares one IP address).
  const limiter = searchLimiter ?? createRateLimiter({ windowMs: 60_000, max: 45, keyOf: (req) => `p${req.player.id}` })

  const q = {
    room: db.prepare('SELECT id, songs_per_player, status, host_spotify_id FROM rooms WHERE id = ?'),
    mine: db.prepare(`SELECT id, spotify_track_id AS trackId, title, artist, album_art AS albumArt, duration_ms AS durationMs
                      FROM songs WHERE player_id = ? ORDER BY id`),
    countMine: db.prepare('SELECT COUNT(*) AS n FROM songs WHERE player_id = ?'),
    roomTrackIds: db.prepare('SELECT spotify_track_id AS trackId, player_id AS playerId FROM songs WHERE room_id = ?'),
    insert: db.prepare(`INSERT INTO songs (room_id, player_id, spotify_track_id, uri, title, artist, album_art, duration_ms)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    oneOfMine: db.prepare('SELECT id FROM songs WHERE id = ? AND player_id = ?'),
    delete: db.prepare('DELETE FROM songs WHERE id = ?'),
    setLocked: db.prepare('UPDATE players SET locked = ? WHERE id = ?'),
  }

  /** Checks that the game is in the picking phase. Songs can only change then. */
  function requirePicking(req) {
    const room = q.room.get(req.room.id)
    if (room.status !== 'picking') throw new HttpError(409, 'songs can only be changed while the game is in the picking phase')
    return room
  }

  function requireNotLocked(req) {
    if (req.player.locked) throw new HttpError(409, 'your choice is locked: unlock it first to change songs')
  }

  router.get('/search', playerAuth, limiter, async (req, res) => {
    const room = requirePicking(req)
    const query = String(req.query.q ?? '')
    if (query.trim().length < 2) return res.json({ tracks: [] })

    const tracks = await getSpotify(room.host_spotify_id).searchTracks(query)
    rememberTracks(tracks) // so "add" can trust the data (see trackIndex.js)

    // Mark what is already in the game: 'mine', 'taken' (by somebody else - not telling who) or 'free'.
    const owner = new Map(q.roomTrackIds.all(req.room.id).map((r) => [r.trackId, r.playerId]))
    res.json({
      tracks: tracks.map((t) => ({
        ...t,
        status: !owner.has(t.trackId) ? 'free' : owner.get(t.trackId) === req.player.id ? 'mine' : 'taken',
      })),
    })
  })

  function myState(req) {
    const room = q.room.get(req.room.id)
    return { songs: q.mine.all(req.player.id), limit: room.songs_per_player, locked: req.player.locked }
  }

  router.get('/mine', playerAuth, (req, res) => {
    res.json(myState(req))
  })

  router.post('/', playerAuth, (req, res) => {
    const room = requirePicking(req)
    requireNotLocked(req)

    const track = lookupTrack(String(req.body?.trackId ?? ''))
    if (!track) throw new HttpError(409, 'please search for the song again')

    if (q.countMine.get(req.player.id).n >= room.songs_per_player) {
      throw new HttpError(409, `you can add at most ${room.songs_per_player} songs`)
    }
    try {
      q.insert.run(req.room.id, req.player.id, track.trackId, track.uri, track.title, track.artist, track.albumArt, track.durationMs)
    } catch (err) {
      // The UNIQUE (room_id, spotify_track_id) rule of the database caught a duplicate.
      if (String(err.code).startsWith('SQLITE_CONSTRAINT')) throw new HttpError(409, 'this song is already in the game')
      throw err
    }
    res.status(201).json(myState(req))
  })

  router.delete('/:id', playerAuth, (req, res) => {
    requirePicking(req)
    requireNotLocked(req)
    // "AND player_id = ?" - you can only ever delete your own songs.
    if (!q.oneOfMine.get(Number(req.params.id), req.player.id)) throw new HttpError(404, 'no such song')
    q.delete.run(Number(req.params.id))
    res.json(myState(req))
  })

  router.post('/lock', playerAuth, (req, res) => {
    const room = requirePicking(req)
    const { n } = q.countMine.get(req.player.id)
    if (n !== room.songs_per_player) throw new HttpError(409, `add exactly ${room.songs_per_player} songs first (you have ${n})`)
    q.setLocked.run(1, req.player.id)
    hub.publish(req.room.id) // everybody sees "x of y locked"
    res.json({ ok: true })
  })

  router.post('/unlock', playerAuth, (req, res) => {
    requirePicking(req)
    q.setLocked.run(0, req.player.id)
    hub.publish(req.room.id)
    res.json({ ok: true })
  })

  return router
}
