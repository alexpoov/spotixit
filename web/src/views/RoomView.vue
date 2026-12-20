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
import GamePanel from '../components/GamePanel.vue'

const session = useSessionStore()
const router = useRouter()

// If the session ends while this page is open (the Host closed the game, or removed
// you), there is nothing to show here any more: go to the home page.
watch(() => session.inRoom, (inRoom) => { if (!inRoom) router.replace('/') })

// The way out is shown on EVERY screen of the room, so nobody is ever stuck
// (a game created by mistake, a player who has to go home...).
async function leave() {
  const running = !['lobby', 'finished'].includes(session.room.status)
  // In the lobby, or when the game is over, nothing is lost, so no question. In between, ask first.
  if (running) {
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

    <GamePanel v-else />

    <button class="link leave" @click="leave">{{ session.room.status === 'finished' ? 'Back to the start page' : session.isHost ? 'Close the game' : 'Leave the game' }}</button>
  </main>
</template>

<style scoped>
/* A "link" button keeps the padding of every button; on this page it should line up with the text above it. */
.leave {
  padding-left: 0;
  padding-right: 0;
}
</style>
