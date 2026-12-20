// web/src/stores/session.js
// The Pinia store: the one place that knows who I am, which room I am in, and
// the latest room state from the server. Every component reads from here, so
// they all update together when the state changes.
//
// Pinia ~ a shared, reactive object. `ref` = state, `computed` = derived
// value, plain functions = actions. (Flask comparison: think of it as a
// per-browser-tab `g` object that also re-renders the page when changed.)

import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { api, getToken, setToken } from '../lib/api.js'
import { openEventStream } from '../lib/sse.js'

export const useSessionStore = defineStore('session', () => {
  const me = ref(null)            // { id, nickname, avatar, isHost }
  const room = ref(null)          // the latest snapshot from the server (null = not in a room)
  const connection = ref('idle')  // 'idle' | 'connecting' | 'online' | 'offline'
  const ready = ref(false)        // true once we have checked whether a saved session exists
  const notice = ref('')          // a message for the home page, e.g. "The host ended the game."

  // The server sends its own time with every game snapshot. Phones often have a
  // wrong clock, so countdowns are computed with the SERVER's time: our clock plus this offset.
  const clockOffset = ref(0)
  const serverNow = () => Date.now() + clockOffset.value

  function setRoom(state) {
    room.value = state
    if (state?.game) clockOffset.value = state.game.serverNow - Date.now()
  }

  let stream = null

  const inRoom = computed(() => !!room.value)
  const isHost = computed(() => !!me.value?.isHost)

  function startStream() {
    stream?.stop()
    stream = openEventStream({
      onState: (state) => setRoom(state),
      onStatus: (status) => { connection.value = status },
      onClosed: () => { clearSession(); notice.value = 'The host ended the game.' },
      onRemoved: () => { clearSession(); notice.value = 'The host removed you from the game.' },
      onUnauthorized: () => clearSession(),
    })
  }

  function clearSession() {
    stream?.stop()
    stream = null
    setToken(null)
    me.value = null
    room.value = null
    connection.value = 'idle'
  }

  /** Called once when the app starts: if a token is saved, restore the session. */
  async function init() {
    if (getToken()) {
      try {
        const data = await api('GET', '/rooms/me')
        me.value = data.me
        setRoom(data.state)
        startStream()
      } catch (err) {
        // 401 = the room is gone or the session expired; a network error = try again on the next load
        if (err.status === 401) clearSession()
      }
    }
    ready.value = true
  }

  // After creating or joining, the server returns a token and the state.
  function enter(data, nickname, avatar, isHostPlayer) {
    setToken(data.token)
    me.value = { id: data.playerId, nickname, avatar, isHost: isHostPlayer }
    setRoom(data.state)
    notice.value = ''
    startStream()
  }

  async function createRoom(form) {
    const data = await api('POST', '/rooms', form)
    // The server chose the Host's name and icon (the Spotify name, a random icon): use its version.
    const mine = data.state.players.find((p) => p.id === data.playerId)
    enter(data, mine.nickname, mine.avatar, true)
  }

  async function joinRoom(form) {
    const data = await api('POST', '/rooms/join', form)
    // The server may have trimmed the nickname or picked an avatar: use its version.
    const mine = data.state.players.find((p) => p.id === data.playerId)
    enter(data, mine.nickname, mine.avatar, false)
  }

  // Changes my own nickname and / or avatar (lobby only). The server answers with the cleaned
  // values (trimmed name), which replace what we know about ourselves. Everybody else gets the
  // change through the live stream.
  async function updateProfile(patch) {
    const data = await api('PATCH', '/rooms/me', patch)
    me.value = data.me
    return data.me
  }

  async function startGame() {
    await api('POST', '/rooms/start')
  }

  async function removePlayer(playerId) {
    await api('POST', `/rooms/players/${playerId}/remove`)
  }

  /** Host: shuffle, create the playlist on Spotify (takes a few seconds). */
  function createPlaylist() {
    return api('POST', '/playlist/create')
  }

  // ---- the game ----
  const loadDevices = async () => (await api('GET', '/game/devices')).devices
  const startMusic = (deviceId) => api('POST', '/game/start', { deviceId })
  const skipSong = () => api('POST', '/game/next')
  const endGame = () => api('POST', '/game/end')
  const vote = (votedForId) => api('POST', '/game/vote', { votedForId })

  async function leave() {
    try { await api('POST', '/rooms/leave') } catch { /* leaving must always work locally */ }
    clearSession()
  }

  return {
    me, room, connection, ready, notice, inRoom, isHost,
    serverNow, init, createRoom, joinRoom, updateProfile, startGame, removePlayer, createPlaylist,
    loadDevices, startMusic, skipSong, endGame, vote, leave,
  }
})
