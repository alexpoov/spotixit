<!--
  RoomView.vue - the page at /room. Which screen it shows depends on the status
  of the game, which comes from the server. Later phases add their screens here.
-->
<script setup>
import { watch } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session.js'
import LobbyPanel from '../components/LobbyPanel.vue'
import PickPanel from '../components/PickPanel.vue'

const session = useSessionStore()
const router = useRouter()

// If the session ends while this page is open (the Host closed the game, or removed
// you), there is nothing to show here any more: go to the home page.
watch(() => session.inRoom, (inRoom) => { if (!inRoom) router.replace('/') })

// The way out is shown on EVERY screen of the room, so nobody is ever stuck
// (a game created by mistake, a player who has to go home...).
async function leave() {
  const started = session.room.status !== 'lobby'
  // In the lobby nothing is lost, so no question. Later, ask first.
  if (started) {
    const text = session.isHost
      ? 'End the game for everybody? This cannot be undone.'
      : 'Leave the game? Your songs will be removed.'
    if (!window.confirm(text)) return
  }
  await session.leave()
  router.replace('/')
}
</script>

<template>
  <main v-if="session.room">
    <p v-if="session.connection === 'offline'" class="banner">Connection lost, reconnecting...</p>

    <LobbyPanel v-if="session.room.status === 'lobby'" />

    <PickPanel v-else-if="session.room.status === 'picking'" />

    <section v-else-if="session.room.status === 'playing'">
      <h1>The playlist is ready</h1>
      <p v-if="session.room.playlistUrl">
        <a :href="session.room.playlistUrl" target="_blank" rel="noopener">Open it in Spotify</a>
      </p>
      <p class="muted">Starting the playback and voting come in the next step.</p>
    </section>

    <section v-else>
      <p class="muted">Game status: {{ session.room.status }}</p>
    </section>

    <button class="link" @click="leave">{{ session.isHost ? 'Close the game' : 'Leave the game' }}</button>
  </main>
</template>
