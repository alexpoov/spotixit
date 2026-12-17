<!--
  FinalPanel.vue - the end of the game: the final standing and the link to
  the playlist. (Awards come in the next step.)
-->
<script setup>
import { useSessionStore } from '../stores/session.js'
import StandingList from './StandingList.vue'

const session = useSessionStore()
</script>

<template>
  <section>
    <h1>Final standing</h1>
    <StandingList :standing="session.room.game.standing" :players="session.room.players" :me-id="session.me.id" />

    <div v-if="session.room.playlistUrl" class="playlist">
      <p>Keep the music from tonight:</p>
      <a class="button primary" :href="session.room.playlistUrl" target="_blank" rel="noopener">Open the playlist in Spotify</a>
    </div>
  </section>
</template>

<style scoped>
.playlist {
  margin-top: 1.5rem;
  text-align: center;
}
</style>
