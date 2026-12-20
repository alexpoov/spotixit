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

// Is this the last song of the playlist? (voting on it, or looking at its results)
const lastSong = computed(() => (game.value.round?.number ?? game.value.reveal?.number ?? 0) >= game.value.totalRounds)

async function end() {
  // While a round is still being voted on, ending the game counts the votes so far: ask first.
  const question = lastSong.value
    ? 'Finish the game now? The votes so far are counted.'
    : 'End the game now? The standing so far becomes the final one.'
  if ((game.value.phase !== 'reveal' || !lastSong.value) && !window.confirm(question)) return
  error.value = ''
  try { await session.endGame() } catch (err) { error.value = err.message }
}

const running = computed(() => ['waiting', 'voting', 'reveal'].includes(game.value.phase))
</script>

<template>
  <section v-if="game">
    <p v-if="running && game.paused" class="banner">
      The music is paused{{ game.phase === 'voting' ? ', so the voting timer waits too' : '' }}.
      {{ session.isHost ? 'Press play in Spotify to go on.' : 'Waiting for the host.' }}
    </p>
    <!-- Purely informative: nothing is wrong with the game, it just does not see a song of the playlist. -->
    <p v-else-if="running && game.foreignSong" class="banner">
      Spotify is playing something that is not from this playlist. The game goes on when a song of the playlist plays again.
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
        <!-- nothing to skip to after the last song: the only way on is to finish -->
        <button v-if="lastSong" @click="end">Finish the game</button>
        <template v-else>
          <button @click="skip">Next song</button>
          <button @click="end">End game</button>
        </template>
      </template>
    </p>
    <p v-else-if="session.isHost && game.phase === 'setup'" class="actions">
      <button @click="end">Cancel the game</button>
    </p>
    <p v-if="error" class="error">{{ error }}</p>

    <!-- the standing, as a sheet that slides over the page -->
    <div v-if="showStanding" class="overlay" @click.self="showStanding = false">
      <div class="sheet">
        <div class="sheet-head">
          <h2>Standing</h2>
          <button class="icon-close" aria-label="Close" @click="showStanding = false">&#10005;</button>
        </div>
        <StandingList :standing="game.standing" :players="session.room.players" :me-id="session.me.id" />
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
  padding: 0.5rem 1rem 1.5rem;
  border-radius: 20px 20px 0 0;
  background: Canvas;
  color: CanvasText;
}
.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.icon-close {
  border: none;
  background: none;
  font-size: 1.3rem;
  line-height: 1;
  padding: 0.4rem 0.6rem;
}
</style>
