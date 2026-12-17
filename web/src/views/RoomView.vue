<!--
  RoomView.vue - the page at /room. Which screen it shows depends on the status
  of the game, which comes from the server. Later phases add their screens here.
-->
<script setup>
import { useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session.js'
import LobbyPanel from '../components/LobbyPanel.vue'

const session = useSessionStore()
const router = useRouter()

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

    <section v-else-if="session.room.status === 'picking'">
      <h1>Pick your songs</h1>
      <p class="muted">The game has started (song picking comes next).</p>
    </section>

    <section v-else>
      <p class="muted">Game status: {{ session.room.status }}</p>
    </section>

    <button class="link" @click="leave">{{ session.isHost ? 'Close the game' : 'Leave the game' }}</button>
  </main>
</template>
