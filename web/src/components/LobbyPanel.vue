<!--
  LobbyPanel.vue - the waiting room: the code + QR to share, who has joined,
  and the Start button for the Host.
-->
<script setup>
import { ref, watch, computed } from 'vue'
import { useRouter } from 'vue-router'
import QRCode from 'qrcode'
import { useSessionStore } from '../stores/session.js'
import Avatar from './Avatar.vue'

const session = useSessionStore()
const router = useRouter()

const error = ref('')
const qr = ref('')

// The link that the QR code opens: our join page with the code filled in.
const joinLink = computed(() => new URL(`${import.meta.env.BASE_URL}join?code=${session.room.code}`, location.origin).href)

// watch + immediate: generate the QR now and again whenever the link changes.
watch(joinLink, async (link) => {
  qr.value = await QRCode.toDataURL(link, { margin: 1, width: 240 })
}, { immediate: true })

const enough = computed(() => session.room.players.length >= session.room.minPlayers)

async function start() {
  error.value = ''
  try {
    await session.startGame() // the new status arrives through the live stream
  } catch (err) {
    error.value = err.message
  }
}

async function leave() {
  await session.leave()
  router.replace('/')
}
</script>

<template>
  <section>
    <p class="muted">Join with this code:</p>
    <p class="code">{{ session.room.code }}</p>
    <img v-if="qr" :src="qr" alt="QR code to join" class="qr" />
    <p class="muted small">{{ joinLink }}</p>

    <h2>Players ({{ session.room.players.length }})</h2>
    <ul class="players">
      <li v-for="p in session.room.players" :key="p.id">
        <Avatar :avatar="p.avatar" :size="40" />
        <span class="name">
          {{ p.nickname }}
          <small v-if="p.isHost" class="muted">(host)</small>
          <small v-if="p.id === session.me.id" class="muted">(you)</small>
        </span>
        <span class="dot" :class="{ on: p.online }" :title="p.online ? 'online' : 'offline'"></span>
      </li>
    </ul>

    <div v-if="session.isHost">
      <p v-if="!enough" class="muted">
        At least {{ session.room.minPlayers }} players are needed to start.
      </p>
      <button class="primary" :disabled="!enough" @click="start">Start the game</button>
    </div>
    <p v-else class="muted">Waiting for the host to start...</p>

    <p v-if="error" class="error">{{ error }}</p>

    <button class="link" @click="leave">{{ session.isHost ? 'Close the game' : 'Leave' }}</button>
  </section>
</template>

<style scoped>
.code {
  font-size: 3rem;
  font-weight: 800;
  letter-spacing: 0.3em;
  margin: 0;
  text-align: center;
}
.qr {
  display: block;
  margin: 0.5rem auto;
  border-radius: 12px;
  background: white;
}
.small {
  font-size: 0.7rem;
  word-break: break-all;
  text-align: center;
}
.players {
  list-style: none;
  padding: 0;
  margin: 0 0 1rem;
}
.players li {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.4rem 0;
}
.name {
  flex: 1;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #888;
}
.dot.on {
  background: #1db954;
}
</style>
