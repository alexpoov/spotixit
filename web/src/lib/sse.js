// web/src/lib/sse.js
// Keeps a live connection to the server (Server-Sent Events) and reconnects
// by itself when it drops.
//
// The browser has a built-in `EventSource` for SSE, but it CANNOT send an
// Authorization header, and we authenticate with a token header. So we read the
// event stream with fetch() and parse the (very simple) text format ourselves:
//
//     event: state
//     data: {"json": "here"}
//     <empty line>
//
// Phones go to sleep, switch from wifi to mobile data, or lose signal in an
// elevator, so reconnecting is normal life here, not an error. After every
// reconnect the server first sends the FULL current state, so nothing that
// happened in between is lost.

import { apiUrl, getToken } from './api.js'

/**
 * @param {object} handlers
 * @param {(state: object) => void} handlers.onState        a new room snapshot arrived
 * @param {() => void}              handlers.onClosed       the room was closed by the Host
 * @param {() => void}              handlers.onRemoved      the Host removed this player
 * @param {() => void}              handlers.onUnauthorized the token is no longer valid
 * @param {(status: 'connecting'|'online'|'offline') => void} handlers.onStatus
 * @returns {{ stop: () => void }}
 */
export function openEventStream({ onState, onClosed, onRemoved, onUnauthorized, onStatus }) {
  let stopped = false
  let controller = null   // lets us abort the current fetch
  let wake = null         // lets us end the waiting between attempts early
  let delay = 500         // wait before the next attempt; grows when it keeps failing

  const sleep = (ms) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    wake = () => { clearTimeout(timer); resolve() }
  })

  async function run() {
    while (!stopped) {
      try {
        onStatus('connecting')
        controller = new AbortController()
        const res = await fetch(apiUrl('/rooms/events'), {
          headers: { Authorization: `Bearer ${getToken()}` },
          signal: controller.signal,
        })
        if (res.status === 401) { onUnauthorized(); return }
        if (!res.ok || !res.body) throw new Error(`stream failed: ${res.status}`)

        onStatus('online')
        delay = 500

        // Read the body piece by piece, as it arrives.
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (true) {
          const { value, done } = await reader.read()
          if (done) break // the server closed the connection
          buffer += decoder.decode(value, { stream: true })

          // A message ends with an empty line; one chunk may hold several, or half of one.
          let end
          while ((end = buffer.indexOf('\n\n')) !== -1) {
            const block = buffer.slice(0, end)
            buffer = buffer.slice(end + 2)
            const event = /^event: (.*)$/m.exec(block)?.[1]
            const data = /^data: (.*)$/m.exec(block)?.[1]
            if (event === 'state' && data) onState(JSON.parse(data))
            if (event === 'closed') { onClosed(); stopped = true; return }
            if (event === 'removed') { onRemoved(); stopped = true; return }
            // lines starting with ":" are heartbeats and have neither event nor data: ignored
          }
        }
      } catch (err) {
        if (stopped) return // we aborted it ourselves
      }
      if (stopped) return
      onStatus('offline')
      await sleep(delay)
      delay = Math.min(delay * 2, 8000)
    }
  }

  // When the user comes back to the tab (unlocks the phone), do not wait for the
  // timer: reconnect right now.
  const onVisible = () => { if (document.visibilityState === 'visible') wake?.() }
  document.addEventListener('visibilitychange', onVisible)

  run()

  return {
    stop() {
      stopped = true
      document.removeEventListener('visibilitychange', onVisible)
      controller?.abort()
      wake?.()
    },
  }
}
