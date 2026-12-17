// server/src/game/engine.js
// The game engine: it follows the music and runs the rounds.
//
//   1. The Host picks a speaker and the playlist starts playing.
//   2. About every 5 seconds the engine asks Spotify "what is playing?" - ONE
//      question per game, not one per player, to stay far below the API quota.
//   3. When a song we have not seen yet is playing, a ROUND starts: players vote
//      on who added the song. The voting deadline is the REAL end of the song
//      minus 10 seconds (the song's start is worked out from Spotify's
//      progress, so a late poll does not shift it).
//   4. A round closes at its deadline (never earlier, so votes can be changed
//      until then): points are calculated, stored, and everybody sees the reveal.
//   5. After the last song the game is finished.
//
// The engine never trusts the clocks of the phones, only this server's clock.

import { scoreRound } from './scoring.js'
import { HttpError } from '../httpError.js'
import { SpotifyApiError } from '../spotify/api.js'

const VOTING_END_BUFFER_MS = 10_000 // voting closes this long before the song ends (Spotify and the web app are never perfectly in sync)
const MIN_VOTING_MS = 8_000         // ...but a round that is picked up very late still gets this much time

export function createEngine({
  db, hub, getSpotify,
  now = () => Date.now(),
  pollMs = 5000,
  autoTimers = true, // tests switch the real timers off and call tick() themselves
}) {
  const q = {
    room: db.prepare('SELECT * FROM rooms WHERE id = ?'),
    players: db.prepare('SELECT id FROM players WHERE room_id = ? ORDER BY id'),
    songByTrack: db.prepare('SELECT * FROM songs WHERE room_id = ? AND spotify_track_id = ?'),
    roundForSong: db.prepare('SELECT id FROM rounds WHERE song_id = ?'),
    roundCount: db.prepare('SELECT COUNT(*) AS n FROM rounds WHERE room_id = ?'),
    songCount: db.prepare('SELECT COUNT(*) AS n FROM songs WHERE room_id = ?'),
    openRound: db.prepare(`
      SELECT r.*, s.player_id AS author_id FROM rounds r JOIN songs s ON s.id = r.song_id
      WHERE r.room_id = ? AND r.closed = 0 ORDER BY r.number DESC LIMIT 1`),
    lastRound: db.prepare('SELECT * FROM rounds WHERE room_id = ? ORDER BY number DESC LIMIT 1'),
    roundById: db.prepare(`
      SELECT r.*, s.player_id AS author_id FROM rounds r JOIN songs s ON s.id = r.song_id WHERE r.id = ?`),
    insertRound: db.prepare(`
      INSERT INTO rounds (room_id, song_id, started_at, deadline_at, closed, number, song_ends_at)
      VALUES (?, ?, ?, ?, 0, ?, ?)`),
    votes: db.prepare('SELECT voter_id AS voterId, voted_for_id AS votedForId FROM votes WHERE round_id = ?'),
    saveVote: db.prepare('INSERT OR REPLACE INTO votes (round_id, voter_id, voted_for_id) VALUES (?, ?, ?)'),
    savePoints: db.prepare('INSERT INTO round_points (round_id, player_id, points) VALUES (?, ?, ?)'),
    closeRound: db.prepare('UPDATE rounds SET closed = 1, closed_at = ?, outcome = ? WHERE id = ?'),
    setPaused: db.prepare('UPDATE rooms SET playback_paused = ? WHERE id = ?'),
    setStatus: db.prepare('UPDATE rooms SET status = ? WHERE id = ?'),
    startPlayback: db.prepare('UPDATE rooms SET device_id = ?, playback_started_at = ?, playback_paused = 0 WHERE id = ?'),
    playingRooms: db.prepare("SELECT id FROM rooms WHERE status = 'playing' AND playback_started_at IS NOT NULL"),
    openRounds: db.prepare('SELECT id, deadline_at FROM rounds WHERE closed = 0'),
  }

  const pollers = new Map()  // roomId -> interval timer
  const closers = new Map()  // roundId -> timeout that closes the round at its deadline
  const ticking = new Set()  // rooms whose tick is running right now (ticks must not overlap)

  // ------------------------------------------------------------------ rounds

  function startRound(room, song, songStartMs) {
    const t = now()
    const endsAt = songStartMs + song.duration_ms
    const deadline = Math.max(endsAt - VOTING_END_BUFFER_MS, t + MIN_VOTING_MS)
    const number = q.roundCount.get(room.id).n + 1
    const info = q.insertRound.run(room.id, song.id, t, deadline, number, endsAt)
    scheduleCloser(Number(info.lastInsertRowid), deadline)
    hub.publish(room.id)
  }

  function scheduleCloser(roundId, deadline) {
    if (!autoTimers) return
    clearTimeout(closers.get(roundId))
    const timer = setTimeout(() => closeRound(roundId), Math.max(0, deadline - now()))
    timer.unref() // a pending timer must not keep the process alive
    closers.set(roundId, timer)
  }

  /** Closes a round: calculates and stores the points. Safe to call twice. */
  function closeRound(roundId) {
    const round = q.roundById.get(roundId)
    if (!round || round.closed) return
    clearTimeout(closers.get(roundId))
    closers.delete(roundId)

    const playerIds = q.players.all(round.room_id).map((p) => p.id)
    let result
    try {
      result = scoreRound({ authorId: round.author_id, playerIds, votes: q.votes.all(roundId) })
    } catch (err) {
      // e.g. the author left the game: nothing sensible to score
      console.error('could not score round', roundId, err.message)
      result = { points: Object.fromEntries(playerIds.map((id) => [id, 0])), outcome: 'none' }
    }

    db.transaction(() => {
      for (const [playerId, points] of Object.entries(result.points)) q.savePoints.run(roundId, Number(playerId), points)
      q.closeRound.run(now(), result.outcome, roundId)
    })()
    hub.publish(round.room_id)
  }

  function closeOpenRound(roomId) {
    const open = q.openRound.get(roomId)
    if (open) closeRound(open.id)
  }

  /** Closes rounds whose deadline has passed (a backup for the timers). */
  function closeDueRounds(roomId, t) {
    const open = q.openRound.get(roomId)
    if (open && t >= open.deadline_at) closeRound(open.id)
  }

  // ------------------------------------------------------------------- votes

  /** A player votes (or changes their vote). Throws HttpError when it is not allowed. */
  function submitVote(roomId, playerId, votedForId) {
    const open = q.openRound.get(roomId)
    if (!open || now() >= open.deadline_at) throw new HttpError(409, 'voting is closed')
    if (open.author_id === playerId) throw new HttpError(409, 'you added this song, so you do not vote')

    const playerIds = q.players.all(roomId).map((p) => p.id)
    if (!Number.isInteger(votedForId) || !playerIds.includes(votedForId)) throw new HttpError(400, 'unknown player')
    if (votedForId === playerId) throw new HttpError(400, 'you cannot vote for yourself')

    q.saveVote.run(open.id, playerId, votedForId)

    // The round does NOT close early when everybody has voted: everybody may
    // change their mind until the deadline, and only then are the votes counted.
    hub.publish(roomId)
  }

  // ---------------------------------------------------------------- playback

  /** The Host chose a speaker: start the playlist there and begin watching it. */
  async function startPlayback(roomId, deviceId) {
    const room = q.room.get(roomId)
    if (!room || room.status !== 'playing' || !room.playlist_id) throw new HttpError(409, 'the playlist is not ready yet')
    if (room.playback_started_at) throw new HttpError(409, 'the music has already been started')
    if (!deviceId) throw new HttpError(400, 'choose a device first')

    try {
      await getSpotify(room.host_spotify_id).startPlaylist(deviceId, room.playlist_id)
    } catch (err) {
      if (!(err instanceof SpotifyApiError)) throw err
      // Always log the real reason: the friendly message below is only our interpretation of it.
      console.error(`could not start the music: ${err.status} ${err.reason ?? ''} ${err.message}`)
      if (err.reason === 'NO_ACTIVE_DEVICE' || err.status === 404) {
        throw new HttpError(409, 'Spotify cannot reach that device. Open Spotify on it, play anything for a second, and try again.')
      }
      if (err.reason === 'PREMIUM_REQUIRED') {
        throw new HttpError(409, 'Spotify says a Premium account is needed to control playback.')
      }
      // Any other refusal: show Spotify's own words, so we know what is really wrong.
      throw new HttpError(409, `Spotify refused to start the music: ${err.message}${err.reason ? ` (${err.reason})` : ''}`)
    }

    q.startPlayback.run(deviceId, now(), roomId)
    hub.publish(roomId)
    startPolling(roomId)
    if (autoTimers) setTimeout(() => tick(roomId), 1500).unref() // look soon, do not wait for the first interval
  }

  /** Host: "next song". Asks Spotify to skip; the next tick notices the new song. */
  async function skip(roomId) {
    const room = q.room.get(roomId)
    if (!room || room.status !== 'playing' || !room.device_id) throw new HttpError(409, 'the music is not playing')
    // After the last song there is nothing to skip to (Spotify would just restart or stop): finish the game instead.
    if (q.roundCount.get(roomId).n >= q.songCount.get(roomId).n) throw new HttpError(409, 'this is the last song: finish the game instead')
    await getSpotify(room.host_spotify_id).skipNext(room.device_id)
    if (autoTimers) setTimeout(() => tick(roomId), 1200).unref()
  }

  /** One look at Spotify. Called by the poller; tests call it directly. */
  async function tick(roomId) {
    if (ticking.has(roomId)) return
    ticking.add(roomId)
    try {
      const room = q.room.get(roomId)
      if (!room || room.status !== 'playing' || !room.playback_started_at) { stopPolling(roomId); return }

      const t = now()
      closeDueRounds(roomId, t)

      let playing
      try {
        playing = await getSpotify(room.host_spotify_id).getNowPlaying()
      } catch (err) {
        console.error(`poll failed for room ${room.code}:`, err.message) // try again next time
        return
      }

      // Is the music paused (or stopped)? Everybody sees a banner.
      const paused = !playing || !playing.isPlaying
      if (paused !== (room.playback_paused === 1)) {
        q.setPaused.run(paused ? 1 : 0, roomId)
        hub.publish(roomId)
      }

      // A song we have not seen yet? Then the previous round is over and a new one starts.
      if (playing) {
        const song = q.songByTrack.get(roomId, playing.trackId)
        if (song && !q.roundForSong.get(song.id)) {
          closeOpenRound(roomId)
          startRound(room, song, t - (playing.progressMs ?? 0))
        }
      }

      maybeFinish(room, t)
    } finally {
      ticking.delete(roomId)
    }
  }

  /** Finished = every song had its round, the last round is closed, and that song has ended. */
  function maybeFinish(room, t) {
    const last = q.lastRound.get(room.id)
    if (!last || !last.closed) return
    if (q.roundCount.get(room.id).n < q.songCount.get(room.id).n) return
    if (t < last.song_ends_at) return
    finish(room.id)
  }

  /** Ends the game (also used by the Host's "End game" button). */
  function finish(roomId) {
    const room = q.room.get(roomId)
    closeOpenRound(roomId)
    stopPolling(roomId)
    q.setStatus.run('finished', roomId)
    hub.publish(roomId)
    pauseQuietly(room)
  }

  /** Stops the music when the game ends (it would otherwise play on, or start over). Failure is not a problem. */
  function pauseQuietly(room) {
    if (!room?.device_id) return
    Promise.resolve()
      .then(() => getSpotify(room.host_spotify_id).pause(room.device_id))
      .catch((err) => console.error('could not pause at the end of the game:', err.message))
  }

  // ----------------------------------------------------------------- polling

  function startPolling(roomId) {
    if (!autoTimers || pollers.has(roomId)) return
    const timer = setInterval(() => tick(roomId), pollMs)
    timer.unref()
    pollers.set(roomId, timer)
  }

  function stopPolling(roomId) {
    clearInterval(pollers.get(roomId))
    pollers.delete(roomId)
  }

  /** After a server restart: pick up the games that were being played. */
  function resumeAll() {
    for (const { id } of q.playingRooms.all()) startPolling(id)
    for (const r of q.openRounds.all()) scheduleCloser(r.id, r.deadline_at)
  }

  function stopAll() {
    for (const timer of pollers.values()) clearInterval(timer)
    for (const timer of closers.values()) clearTimeout(timer)
    pollers.clear()
    closers.clear()
  }

  return { startPlayback, skip, tick, submitVote, closeRound, finish, resumeAll, stopAll }
}
