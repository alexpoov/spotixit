<!--
  LobbyPanel.vue - the waiting room: your own name and icon (editable until the Host starts),
  who has joined, an "Invite friends" box (code, QR, link) and the Start button for the Host.
-->
<script setup>
import { ref, watch, computed, onBeforeUnmount } from 'vue'
import QRCode from 'qrcode'
import { useSessionStore } from '../stores/session.js'
import PlayerList from './PlayerList.vue'
import ProfileEditor from './ProfileEditor.vue'

const session = useSessionStore()

const error = ref('')
const qr = ref('')

// The link that the QR code opens: our join page with the code filled in.
const joinLink = computed(() => new URL(`${import.meta.env.BASE_URL}join?code=${session.room.code}`, location.origin).href)

// watch + immediate: generate the QR now and again whenever the link changes.
watch(joinLink, async (link) => {
  qr.value = await QRCode.toDataURL(link, { margin: 1, width: 240 })
}, { immediate: true })

const inviteOpen = ref(session.room.players.length <= 1) // open while nobody has joined yet

const enough = computed(() => session.room.players.length >= session.room.minPlayers)

// ---- copy the join link ----
const linkEl = ref(null)
const copied = ref(false)
let copiedTimer = null

async function copyLink() {
  try {
    await navigator.clipboard.writeText(joinLink.value)
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 2000)
  } catch {
    // The clipboard is only available on https pages (and localhost). Otherwise select the
    // text, so the phone's own "Copy" menu is one tap away.
    window.getSelection()?.selectAllChildren(linkEl.value)
  }
}
onBeforeUnmount(() => clearTimeout(copiedTimer))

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
    <!-- On top: the first thing everybody does after joining is to check their own name and icon. -->
    <ProfileEditor />

    <h2>Players ({{ session.room.players.length }})</h2>
    <PlayerList
      :players="session.room.players"
      :me-id="session.me.id"
      :can-remove="session.isHost"
      @remove="remove"
    />

    <!-- "Invite friends": the code, the QR and the link, tucked away until somebody needs them.
         <details> is a toggle built into HTML. It starts open only for a Host who is still alone
         (the first thing to do is to share the code); `inviteOpen` remembers what the user did,
         so a new player joining never snaps the box shut while somebody is scanning it. -->
    <details class="invite" :open="inviteOpen" @toggle="inviteOpen = $event.target.open">
      <summary>Invite friends</summary>
      <p class="muted">Join with this code:</p>
      <p class="code">{{ session.room.code }}</p>
      <img v-if="qr" :src="qr" alt="QR code to join" class="qr" />
      <!-- The link looks like muted text but is a button: one tap copies it. -->
      <button ref="linkEl" type="button" class="copy-link muted small" @click="copyLink">{{ joinLink }}</button>
      <p class="muted small hint">{{ copied ? 'Copied \u2713' : 'Tap the link to copy it' }}</p>
    </details>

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
/* A button that looks like the muted link text it shows (the global button style is a green pill). */
.copy-link {
  display: block;
  width: 100%;
  padding: 0.2rem 0;
  border: none;
  border-radius: 6px;
  background: none;
  font-weight: 400;
  color: inherit;
  text-decoration: underline dotted;
  cursor: pointer;
}
.hint {
  margin: 0.2rem 0 0.5rem;
}
</style>
