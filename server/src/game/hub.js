// server/src/game/hub.js
// The "hub" keeps the open live connections (Server-Sent Events) and pushes
// the room state to everybody in a room whenever something changes.
//
// What is SSE? The browser makes one normal HTTP request and the server simply
// never finishes the answer: it keeps the connection open and writes small text
// messages into it from time to time:
//
//     event: state
//     data: {"code":"ABCD", ...}
//     <empty line = end of message>
//
// It is one-way (server -> browser). Things the user does (vote, add a song)
// are ordinary POST requests; the server saves them and calls hub.publish().
//
// Flask comparison: Flask can do this with a generator response; in Node you
// just keep `res` around and call res.write() whenever you like.

import { buildRoomState } from './roomState.js'

const HEARTBEAT_MS = 25_000     // proxies (nginx) close connections that stay silent for too long
const OFFLINE_GRACE_MS = 3_000  // a page refresh reconnects within this time, so nobody flickers "offline"

export function createHub(db, config, now = () => Date.now()) {
  /** roomId -> Set of open connections: { res, playerId } */
  const rooms = new Map()
  /** playerId -> how many connections this player has open (several tabs are possible) */
  const connections = new Map()

  const isOnline = (playerId) => (connections.get(playerId) ?? 0) > 0

  function send(res, event, data) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  /** Sends the current state of the room to everybody connected to it. */
  // Everybody gets the same snapshot except for the small `you` block, so it is built per connection.
  function publish(roomId) {
    for (const { res, playerId } of rooms.get(roomId) ?? []) {
      const state = buildRoomState(db, config, roomId, isOnline, playerId, now())
      if (state) send(res, 'state', state)
    }
  }

  /** Opens a live connection for a player. Called by the GET /events route. */
  function subscribe(roomId, playerId, req, res) {
    res.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // tells nginx: do not buffer this response
    })
    res.flushHeaders()

    if (!rooms.has(roomId)) rooms.set(roomId, new Set())
    const connection = { res, playerId }
    rooms.get(roomId).add(connection)
    connections.set(playerId, (connections.get(playerId) ?? 0) + 1)

    // First message: the full state, so a (re)connecting browser is instantly up to date.
    publish(roomId)

    // Lines starting with ":" are comments in SSE: ignored by the browser, but they keep the line alive.
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS)

    // 'close' fires when the browser goes away (tab closed, phone locked, network lost).
    req.on('close', () => {
      clearInterval(heartbeat)
      rooms.get(roomId)?.delete(connection)
      connections.set(playerId, Math.max(0, (connections.get(playerId) ?? 1) - 1))
      if (connections.get(playerId) === 0) {
        // Wait a moment before telling everyone: it may just be a refresh.
        setTimeout(() => { if (!isOnline(playerId)) publish(roomId) }, OFFLINE_GRACE_MS).unref()
      }
    })
  }

  /** The room is over (host left): tell everybody and hang up. */
  function closeRoom(roomId) {
    for (const { res } of rooms.get(roomId) ?? []) {
      send(res, 'closed', {})
      res.end()
    }
    rooms.delete(roomId)
  }

  /** The Host removed a player: tell that player's open tabs, then hang up on them. */
  function disconnectPlayer(roomId, playerId) {
    for (const connection of rooms.get(roomId) ?? []) {
      if (connection.playerId !== playerId) continue
      send(connection.res, 'removed', {})
      connection.res.end()
    }
  }

  return { publish, subscribe, closeRoom, disconnectPlayer, isOnline }
}
