<!--
  VotePanel.vue - one round: the countdown, the song (as much as the Host
  allowed to show), and a button per player to vote. The author of the song
  just watches. Votes can be changed until the time is up.
-->
<script setup>
import { ref, computed, watch } from 'vue'
import { useSessionStore } from '../stores/session.js'
import { useCountdown } from '../lib/useCountdown.js'
import Avatar from './Avatar.vue'

const session = useSessionStore()
const game = computed(() => session.room.game)
const round = computed(() => game.value.round)

const remainingMs = useCountdown(() => round.value.deadlineAt, () => round.value.frozenMs)
const frozen = computed(() => round.value.frozenMs != null)
const open = computed(() => remainingMs.value > 0)
const clock = computed(() => {
  const s = Math.ceil(remainingMs.value / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})
// The bar shrinks from full to empty. "Full" is the most time we have seen on the clock in
// this round: the deadline can move (after a pause the server recalculates it), so the
// round's start and deadline are not a reliable total.
const peakMs = ref(1)
watch(remainingMs, (ms) => { if (ms > peakMs.value) peakMs.value = ms }, { immediate: true })
const barPercent = computed(() => Math.min(100, (remainingMs.value / peakMs.value) * 100))

const others = computed(() => session.room.players.filter((p) => p.id !== session.me.id))
const isAuthor = computed(() => !!session.room.you?.isAuthor)
const votersTotal = computed(() => session.room.players.length - 1) // everybody except the author
const error = ref('')

// "pending" makes the button react at once; the server's answer then confirms it.
const pending = ref(null)
const chosen = computed(() => pending.value ?? session.room.you?.vote ?? null)

async function vote(player) {
  if (!open.value) return
  error.value = ''
  const before = pending.value
  pending.value = player.id
  try {
    await session.vote(player.id)
  } catch (err) {
    pending.value = before
    error.value = err.message
  }
}

const hasVoted = (player) => round.value.voted.includes(player.id)
</script>

<template>
  <section>
    <div class="head">
      <span class="muted">Song {{ round.number }} of {{ game.totalRounds }}</span>
      <strong class="clock" :class="{ low: remainingMs < 15000 && !frozen }">
        <span v-if="frozen" title="The music is paused, so the timer waits">&#9208;</span>
        {{ open ? clock : 'Time is up' }}
      </strong>
    </div>
    <div class="bar"><div class="fill" :style="{ width: barPercent + '%' }"></div></div>

    <div class="song">
      <img v-if="round.song.albumArt" :src="round.song.albumArt" alt="" class="cover" />
      <div v-else class="cover placeholder">&#9835;</div>
      <div class="titles">
        <div class="title">{{ round.song.title ?? '???' }}</div>
        <div class="muted">{{ round.song.artist ?? '???' }}</div>
      </div>
    </div>

    <p v-if="isAuthor" class="banner">This is YOUR song. Keep a straight face!</p>
    <template v-else>
      <h2>Who added this song?</h2>
      <div class="choices">
        <button
          v-for="p in others"
          :key="p.id"
          class="choice"
          :class="{ chosen: chosen === p.id }"
          :disabled="!open"
          @click="vote(p)"
        >
          <Avatar :avatar="p.avatar" :size="48" />
          <span class="nick">{{ p.nickname }}</span>
        </button>
      </div>
    </template>

    <p class="muted">
      {{ round.voted.length }} of {{ votersTotal }} have voted
      <template v-if="open">
        <template v-if="!isAuthor && chosen"> - you can change yours until the time is up</template>
      </template>
      <template v-else> - counting the votes...</template>
    </p>
    <p v-if="error" class="error">{{ error }}</p>
  </section>
</template>

<style scoped>
.head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.clock {
  font-size: 1.8rem;
  font-variant-numeric: tabular-nums;
}
.clock.low {
  color: #e5484d;
}
.bar {
  height: 6px;
  border-radius: 3px;
  background: rgba(127, 127, 127, 0.25);
  overflow: hidden;
}
.fill {
  height: 100%;
  background: var(--green);
  transition: width 0.3s linear;
}
.song {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin: 1rem 0;
}
.cover {
  width: 88px;
  height: 88px;
  border-radius: 10px;
  object-fit: cover;
  flex-shrink: 0;
}
.placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 2.5rem;
  background: rgba(127, 127, 127, 0.2);
}
.titles {
  min-width: 0;
}
.title {
  font-size: 1.2rem;
  font-weight: 700;
}
.choices {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
  gap: 10px;
}
.choice {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.3rem;
  padding: 0.7rem 0.3rem;
  border-radius: 16px;
}
.choice.chosen {
  border-color: var(--green);
  background: rgba(29, 185, 84, 0.18);
}
.nick {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
