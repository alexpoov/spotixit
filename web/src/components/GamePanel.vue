<!--
  GamePanel.vue - everything from "the playlist is ready" to the final
  standing. It only decides WHICH screen to show, from game.phase (the server
  decides the phase):

    setup    the Host picks a speaker
    waiting  the music started, the first song is not detected yet
    voting   a song is playing: vote
    reveal   between songs: results of the last one
    finished the end
-->
<script setup>
import { ref, computed } from 'vue'
import { useSessionStore } from '../stores/session.js'
import SetupPanel from './SetupPanel.vue'
import VotePanel from './VotePanel.vue'
import RevealPanel from './RevealPanel.vue'
import FinalPanel from './FinalPanel.vue'
import StandingList from './StandingList.vue'

const session = useSessionStore()
const game = computed(() => session.room.game)
const showStanding = ref(false) // the side panel with the current standing
const error = ref('')

async function skip() {
  error.value = ''
  try { await session.skipSong() } catch (err) { error.value = err.message }
}

async function end() {
  if (!window.confirm('End the game now? The standing so far becomes the final one.')) return
  error.value = ''
  try { await session.endGame() } catch (err) { error.value = err.message }
}

const running = computed(() => ['waiting', 'voting', 'reveal'].includes(game.value.phase))
</script>

<template>
  <section v-if="game">
    <p v-if="running && game.paused" class="banner">
      The music is paused.
      {{ session.isHost ? 'Press play in Spotify to go on.' : 'Waiting for the host.' }}
    </p>

    <SetupPanel v-if="game.phase === 'setup'" />

    <section v-else-if="game.phase === 'waiting'">
      <h1>Get ready</h1>
      <p class="muted">The music is starting. Waiting for the first song...</p>
    </section>

    <!-- :key makes a fresh panel (and a fresh countdown) for every round -->
    <VotePanel v-else-if="game.phase === 'voting'" :key="game.round.number" />
    <RevealPanel v-else-if="game.phase === 'reveal'" :key="game.reveal.number" />
    <FinalPanel v-else-if="game.phase === 'finished'" />

    <p v-if="running" class="actions">
      <button @click="showStanding = true">Standing</button>
      <template v-if="session.isHost">
        <button @click="skip">Next song</button>
        <button @click="end">End game</button>
      </template>
    </p>
    <p v-else-if="session.isHost && game.phase === 'setup'" class="actions">
      <button @click="end">Cancel the game</button>
    </p>
    <p v-if="error" class="error">{{ error }}</p>

    <!-- the standing, as a sheet that slides over the page -->
    <div v-if="showStanding" class="overlay" @click.self="showStanding = false">
      <div class="sheet">
        <h2>Standing</h2>
        <StandingList :standing="game.standing" :players="session.room.players" :me-id="session.me.id" />
        <button class="primary" @click="showStanding = false">Close</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 1.5rem;
}
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  z-index: 10;
}
.sheet {
  width: 100%;
  max-width: 480px;
  max-height: 80vh;
  overflow-y: auto;
  padding: 1rem 1rem 1.5rem;
  border-radius: 20px 20px 0 0;
  background: Canvas;
  color: CanvasText;
}
</style>
