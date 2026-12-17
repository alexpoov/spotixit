<!--
  SetupPanel.vue - before the music: the Host chooses the speaker (a Spotify
  Connect device) and starts the playlist. Everybody else waits.
-->
<script setup>
import { ref, onMounted } from 'vue'
import { useSessionStore } from '../stores/session.js'
import PlaylistCover from './PlaylistCover.vue'

const session = useSessionStore()

const devices = ref([])
const deviceId = ref('')
const loading = ref(false)
const starting = ref(false)
const error = ref('')

async function refresh() {
  loading.value = true
  error.value = ''
  try {
    devices.value = await session.loadDevices()
    // keep the choice if the device is still there, else prefer the active one
    if (!devices.value.some((d) => d.id === deviceId.value)) {
      deviceId.value = (devices.value.find((d) => d.isActive) ?? devices.value[0])?.id ?? ''
    }
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function start() {
  starting.value = true
  error.value = ''
  try {
    await session.startMusic(deviceId.value) // the next phase arrives through the live stream
  } catch (err) {
    error.value = err.message
  } finally {
    starting.value = false
  }
}

onMounted(() => { if (session.isHost) refresh() })
</script>

<template>
  <section>
    <h1>The playlist is ready</h1>
    <PlaylistCover v-if="session.room.playlistCover" />
    <p v-if="session.room.playlistUrl">
      <a :href="session.room.playlistUrl" target="_blank" rel="noopener">Open it in Spotify</a>
    </p>

    <div v-if="session.isHost">
      <h2>Where should it play?</h2>
      <p class="muted">
        Pick the speaker or the phone that is connected to the speakers. It must be on the list: if it is not,
        open Spotify on it, play any song for a second, and press Refresh.
      </p>

      <p v-if="loading" class="muted">Looking for devices...</p>
      <p v-else-if="!devices.length" class="muted">No devices found.</p>
      <label v-for="d in devices" :key="d.id" class="device">
        <input v-model="deviceId" type="radio" name="device" :value="d.id" />
        <span>{{ d.name }} <small class="muted">({{ d.type }}{{ d.isActive ? ', active' : '' }})</small></span>
      </label>

      <p>
        <button type="button" :disabled="loading" @click="refresh">Refresh</button>
      </p>
      <button class="primary" :disabled="!deviceId || starting" @click="start">
        {{ starting ? 'Starting...' : 'Start the music' }}
      </button>
      <p v-if="error" class="error">{{ error }}</p>
    </div>
    <p v-else class="muted">Waiting for the host to start the music...</p>
  </section>
</template>

<style scoped>
.device {
  flex-direction: row;
  align-items: center;
  gap: 0.6rem;
  font-weight: 400;
  padding: 0.4rem 0;
}
</style>
