// server/src/routes/playlist.js
// Everything about the playlist: the name dice, the cover templates and the
// moment when the real Spotify playlist is created.
//
//   GET  /api/playlist/names/random     a random funny name (the dice)
//   GET  /api/playlist/covers           names of the cover templates
//   GET  /api/playlist/covers/files/x  the raw template picture (for thumbnails)
//   GET  /api/playlist/covers/preview   the cover with a title drawn on it (JPEG)
//   POST /api/playlist/covers/preview-photo  the same for the Host's own photo (the JPEG is in the request body)
//   PUT  /api/playlist/photo            Host: use this photo for the cover (the finished cover is stored)
//   GET  /api/playlist/cover            the cover of my game's playlist (JPEG)
//   POST /api/playlist/create           Host: shuffle, create the playlist, upload the cover

import express, { Router } from 'express'
import { randomInt } from 'node:crypto'
import { createPlayerAuth, requireHost } from '../auth/playerAuth.js'
import { createHostAuth } from '../auth/hostSession.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { randomName } from '../game/playlistNames.js'
import { listCovers, resolveCover, renderCover, BadPhotoError, MAX_COVER_BYTES } from '../game/cover.js'
import { HttpError } from '../httpError.js'

/** Fisher-Yates shuffle with a cryptographic random generator. Returns a new array. */
export function shuffled(items) {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * The text under the playlist's title on Spotify: who played, when, and with what.
 * Spotify's description limit is about 300 characters, so a long list is cut.
 */
export function describePlaylist(nicknames, dateText) {
  const text = `Played by ${nicknames.join(', ')} on ${dateText}. Made with spotixit.`
  const chars = [...text]
  return chars.length <= 300 ? text : chars.slice(0, 299).join('') + '…'
}

const todayText = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export function createPlaylistRouter({ db, config, hub, getSpotify, previewLimiter }) {
  const router = Router()
  const hostAuth = createHostAuth(db)
  const playerAuth = createPlayerAuth(db)
  const limiter = previewLimiter ?? createRateLimiter({ windowMs: 60_000, max: 30 })

  // A photo comes as the raw request body (Content-Type: image/jpeg), not as JSON.
  // `express.raw` reads it into a Buffer, and refuses anything over the limit with a
  // 413 error. The browser shrinks photos to ~1200 px first, so real ones are < 1 MB.
  // Flask comparison: request.get_data(), but with the size cap built in.
  const photoBody = express.raw({ type: 'image/jpeg', limit: '6mb' })
  const photoOf = (req) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'send a JPEG picture')
    return req.body
  }
  // Renders a cover from a photo; a broken / wrong / huge picture is the Host's mistake (400), not ours (500).
  async function renderPhotoCover(photo, title) {
    try {
      return await renderCover({ photo, title, dateText: todayText() })
    } catch (err) {
      if (err instanceof BadPhotoError) throw new HttpError(400, err.message)
      throw err
    }
  }

  router.get('/names/random', (req, res) => {
    res.json({ name: randomName(config.namesFile) })
  })

  router.get('/covers', (req, res) => {
    res.json({ covers: listCovers(config.coversDir) })
  })

  router.use('/covers/files', express.static(config.coversDir, { maxAge: '1h', fallthrough: false }))

  // Used by the "new game" form to show what the cover will look like.
  // Rendering costs CPU, so: Host login required + a rate limit.
  router.get('/covers/preview', hostAuth, limiter, async (req, res) => {
    const title = String(req.query.title ?? '').trim() || 'Your playlist'
    const file = req.query.file ? String(req.query.file) : null
    const templatePath = resolveCover(config.coversDir, file)
    if (file && !templatePath) throw new HttpError(404, 'unknown cover')
    // "Auto" covers: the browser rolls a new number on every tap of the Auto tile.
    const seed = /^\d{1,6}$/.test(String(req.query.seed ?? '')) ? Number(req.query.seed) : null
    const jpeg = await renderCover({ templatePath, seed: templatePath ? null : seed, title: title.slice(0, 100), dateText: todayText() })
    res.type('jpeg').set('Cache-Control', 'private, max-age=60').send(jpeg)
  })

  // Preview of a cover made from the Host's photo. The photo travels with every
  // request (the server keeps nothing until the game is created), so the browser
  // sends a small version. Order matters: log in first, THEN read the body.
  router.post('/covers/preview-photo', hostAuth, limiter, photoBody, async (req, res) => {
    const title = String(req.query.title ?? '').trim() || 'Your playlist'
    const jpeg = await renderPhotoCover(photoOf(req), title.slice(0, 100))
    res.type('jpeg').set('Cache-Control', 'no-store').send(jpeg)
  })

  // The Host's photo for the real cover. We render the FINISHED cover (title + date on
  // the photo) and keep only that; the original photo is never stored. It is deleted
  // with the room (see cleanup.js), together with everything else of the game.
  router.put('/photo', playerAuth, requireHost, limiter, photoBody, async (req, res) => {
    const room = q.room.get(req.room.id)
    if (!['lobby', 'picking'].includes(room.status)) throw new HttpError(409, 'too late to change the cover')
    const jpeg = await renderPhotoCover(photoOf(req), room.playlist_name)
    if (jpeg.length > MAX_COVER_BYTES) throw new HttpError(400, 'that picture could not be made small enough')
    q.saveCover.run(room.id, jpeg)
    res.json({ ok: true })
  })

  // The cover of MY game. Players load it with fetch() and the token header; an <img src> tag cannot send headers.
  router.get('/cover', playerAuth, (req, res) => {
    const cover = q.getCover.get(req.room.id)
    if (!cover) throw new HttpError(404, 'no cover')
    res.type('jpeg').set('Cache-Control', 'private, max-age=3600').send(cover.jpeg)
  })

  const q = {
    room: db.prepare('SELECT * FROM rooms WHERE id = ?'),
    players: db.prepare('SELECT id, nickname, locked FROM players WHERE room_id = ? ORDER BY id'),
    songs: db.prepare('SELECT id, uri, position FROM songs WHERE room_id = ? ORDER BY id'),
    setPosition: db.prepare('UPDATE songs SET position = ? WHERE id = ?'),
    savePlaylist: db.prepare('UPDATE rooms SET playlist_id = ?, playlist_url = ? WHERE id = ?'),
    setStatus: db.prepare('UPDATE rooms SET status = ? WHERE id = ?'),
    saveCover: db.prepare('INSERT OR REPLACE INTO room_covers (room_id, jpeg) VALUES (?, ?)'),
    getCover: db.prepare('SELECT jpeg FROM room_covers WHERE room_id = ?'),
  }

  // Creating takes a few seconds (several Spotify calls). If the Host double-taps
  // the button, the second request must not start a second creation.
  const inProgress = new Set()

  router.post('/create', playerAuth, requireHost, async (req, res) => {
    const room = q.room.get(req.room.id)
    if (room.status !== 'picking') throw new HttpError(409, 'the playlist can only be created during song picking')
    if (inProgress.has(room.id)) throw new HttpError(409, 'the playlist is already being created')

    const players = q.players.all(room.id)
    if (players.length < config.minPlayers) throw new HttpError(409, `at least ${config.minPlayers} players are needed`)
    if (players.some((p) => !p.locked)) throw new HttpError(409, 'not everybody has locked their songs yet')
    const songs = q.songs.all(room.id)
    if (songs.length !== players.length * room.songs_per_player) throw new HttpError(409, 'the number of songs does not match')

    inProgress.add(room.id)
    try {
      // 1. THE shuffle: done once, here, and saved. If a later step fails and the
      //    Host tries again, the saved order is reused (never reshuffled).
      if (songs.some((s) => s.position === null)) {
        db.transaction(() => {
          shuffled(songs).forEach((song, index) => q.setPosition.run(index, song.id))
        })()
      }
      const ordered = db.prepare('SELECT uri FROM songs WHERE room_id = ? ORDER BY position').all(room.id)

      const spotify = getSpotify(room.host_spotify_id)
      const title = room.playlist_name
      const dateText = todayText()

      // 2. the playlist itself (skipped when a previous attempt already made it)
      let { playlist_id: playlistId, playlist_url: playlistUrl } = room
      if (!playlistId) {
        const created = await spotify.createPlaylist(title, describePlaylist(players.map((p) => p.nickname), dateText))
        playlistId = created.id
        playlistUrl = created.url
        q.savePlaylist.run(playlistId, playlistUrl, room.id) // saved at once, so a retry does not make a second one
      }

      // 3. the songs, in the shuffled order ("set", so repeating it is harmless)
      await spotify.setItems(playlistId, ordered.map((s) => s.uri))

      // 4. the cover. If this fails the game still works, just with Spotify's default cover.
      //    The picture is saved first, so the app can show it even if the upload to Spotify fails.
      let coverUploaded = false
      try {
        // A cover may already be stored: the Host's own photo (rendered when it was uploaded),
        // or the one of an earlier attempt. Otherwise it is made now from the template / Auto style.
        let jpeg = q.getCover.get(room.id)?.jpeg
        if (!jpeg) {
          jpeg = await renderCover({ templatePath: resolveCover(config.coversDir, room.cover_file), seed: room.cover_seed, title, dateText })
          if (jpeg.length > MAX_COVER_BYTES) throw new Error('cover too big')
          q.saveCover.run(room.id, jpeg)
        }
        await spotify.uploadCover(playlistId, jpeg)
        coverUploaded = true
      } catch (err) {
        console.error('cover step failed (continuing without it):', err.message)
      }

      // 5. done: the game can move on
      q.setStatus.run('playing', room.id)
      hub.publish(room.id)
      res.json({ ok: true, playlistUrl, coverUploaded })
    } finally {
      inProgress.delete(room.id)
    }
  })

  return router
}
