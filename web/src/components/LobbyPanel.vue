<!--
  LobbyPanel.vue - the waiting room: who has joined (a pencil on your own row opens a sheet to
  change your name and icon until the Host starts), "Invite more friends" (code, QR, link)
  and the Start button for the Host.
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

const editing = ref(false) // is the name/icon sheet open?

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
    <h2>Players ({{ session.room.players.length }})</h2>
    <PlayerList
      :players="session.room.players"
      :me-id="session.me.id"
      :can-remove="session.isHost"
      can-edit
      @remove="remove"
      @edit="editing = true"
    />

    <p v-if="!session.isHost" class="muted">Waiting for the host to start...</p>

    <!-- Always visible: somebody may need the code or the QR at any moment. -->
    <div class="invite">
      <h2>Invite more friends</h2>
      <p class="muted">Join with this code:</p>
      <p class="code">{{ session.room.code }}</p>
      <img v-if="qr" :src="qr" alt="QR code to join" class="qr" />
      <!-- The link looks like muted text but is a button: one tap copies it. -->
      <button ref="linkEl" type="button" class="copy-link muted small" @click="copyLink">{{ joinLink }}</button>
      <p class="muted small hint">{{ copied ? 'Copied \u2713' : 'Tap the link to copy it' }}</p>
    </div>

    <div v-if="session.isHost">
      <p v-if="!enough" class="muted">
        At least {{ session.room.minPlayers }} players are needed to start.
      </p>
      <button class="primary" :disabled="!enough" @click="start">Start the game</button>
    </div>

    <!-- The editor sheet. v-if builds it only while open, so it starts from the current name each time.
         Teleport moves it to <body>, so no parent's layout can clip the fixed overlay.
         A tap on the dark backdrop (.self) or on Done closes it; edits are already saved by then. -->
    <Teleport to="body">
      <div v-if="editing" class="backdrop" @click.self="editing = false">
        <div class="sheet" role="dialog" aria-modal="true">
          <ProfileEditor />
          <button class="primary done" @click="editing = false">Done</button>
        </div>
      </div>
    </Teleport>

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
.invite {
  margin: 1rem 0 1.5rem;
}
/* The bottom sheet: dims the page and holds the editor at the bottom edge. */
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
}
.sheet {
  width: 100%;
  max-width: 32rem;
  max-height: 90vh;
  overflow-y: auto;
  box-sizing: border-box;
  padding: 1rem 1.25rem 1.5rem;
  border-radius: 16px 16px 0 0;
  background: #181818;
}
.done {
  width: 100%;
  margin-top: 0.5rem;
}
</style>
