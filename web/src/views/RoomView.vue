<!--
  RoomView.vue - the page at /room. Which screen it shows depends on the status
  of the game, which comes from the server. Later phases add their screens here.
-->
<script setup>
import { useSessionStore } from '../stores/session.js'
import LobbyPanel from '../components/LobbyPanel.vue'

const session = useSessionStore()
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
  </main>
</template>
