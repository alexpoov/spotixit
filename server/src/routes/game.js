// server/src/routes/game.js
// What happens while the music plays.
//
//   GET  /api/game/devices   Host: the speakers / phones Spotify can play on
//   POST /api/game/start     Host: start the playlist on a device  { deviceId }
//   POST /api/game/next      Host: skip to the next song (if the sync breaks)
//   POST /api/game/vote      anybody: vote for who added the song  { votedForId }
//   POST /api/game/end       Host: end the game now

import { Router } from 'express'
import { createPlayerAuth, requireHost } from '../auth/playerAuth.js'
import { HttpError } from '../httpError.js'

export function createGameRouter({ db, hub, engine, getSpotify }) {
  const router = Router()
  const playerAuth = createPlayerAuth(db)
  const hostOnly = [playerAuth, requireHost]

  const hostSpotifyId = db.prepare('SELECT host_spotify_id AS id FROM rooms WHERE id = ?')

  router.get('/devices', ...hostOnly, async (req, res) => {
    const devices = await getSpotify(hostSpotifyId.get(req.room.id).id).getDevices()
    res.json({ devices })
  })

  router.post('/start', ...hostOnly, async (req, res) => {
    await engine.startPlayback(req.room.id, String(req.body?.deviceId ?? ''))
    res.json({ ok: true })
  })

  router.post('/next', ...hostOnly, async (req, res) => {
    await engine.skip(req.room.id)
    res.json({ ok: true })
  })

  router.post('/vote', playerAuth, (req, res) => {
    if (req.room.status !== 'playing') throw new HttpError(409, 'there is nothing to vote on right now')
    engine.submitVote(req.room.id, req.player.id, Number(req.body?.votedForId))
    res.json({ ok: true })
  })

  router.post('/end', ...hostOnly, (req, res) => {
    if (req.room.status !== 'playing') throw new HttpError(409, 'the game is not running')
    engine.finish(req.room.id)
    res.json({ ok: true })
  })

  return router
}
