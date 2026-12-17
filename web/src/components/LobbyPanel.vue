<!--
  LobbyPanel.vue - the waiting room: the code + QR to share, who has joined,
  and the Start button for the Host.
-->
<script setup>
import { ref, watch, computed } from 'vue'
import QRCode from 'qrcode'
import { useSessionStore } from '../stores/session.js'
import PlayerList from './PlayerList.vue'

const session = useSessionStore()

const error = ref('')
const qr = ref('')

// The link that the QR code opens: our join page with the code filled in.
const joinLink = computed(() => new URL(`${import.meta.env.BASE_URL}join?code=${session.room.code}`, location.origin).href)

// watch + immediate: generate the QR now and again whenever the link changes.
watch(joinLink, async (link) => {
  qr.value = await QRCode.toDataURL(link, { margin: 1, width: 240 })
}, { immediate: true })

const enough = computed(() => session.room.players.length >= session.room.minPlayers)

async function remove(player) {
  if (window.confirm(`Remove ${player.nickname} from the game?`)) {
    await session.removePlayer(player.id).catch((err) => { error.value = err.message })
  }
}

async function start() {
  error.value = ''
  try {
    await session.startGame() // the new status arrives through the live stream
  } catch (err) {
    error.value = err.message
  }
}
</script>

<template>
  <section>
    <p class="muted">Join with this code:</p>
    <p class="code">{{ session.room.code }}</p>
    <img v-if="qr" :src="qr" alt="QR code to join" class="qr" />
    <p class="muted small">{{ joinLink }}</p>

    <h2>Players ({{ session.room.players.length }})</h2>
    <PlayerList
      :players="session.room.players"
      :me-id="session.me.id"
      :can-remove="session.isHost"
      @remove="remove"
    />

    <div v-if="session.isHost">
      <p v-if="!enough" class="muted">
        At least {{ session.room.minPlayers }} players are needed to start.
      </p>
      <button class="primary" :disabled="!enough" @click="start">Start the game</button>
    </div>
    <p v-else class="muted">Waiting for the host to start...</p>

    <p v-if="error" class="error">{{ error }}</p>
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
</style>
