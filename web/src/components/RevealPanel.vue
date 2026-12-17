<!--
  RevealPanel.vue - between two songs: who added it, who guessed what, the
  points, and the standing. The standing first shows the order BEFORE this
  round and then slides to the new order, so you can see who climbed.
-->
<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useSessionStore } from '../stores/session.js'
import Avatar from './Avatar.vue'
import StandingList from './StandingList.vue'
import { byRanking } from '../lib/standing.js'

const session = useSessionStore()
const game = computed(() => session.room.game)
const reveal = computed(() => game.value.reveal)
const players = computed(() => session.room.players)
const byId = (id) => players.value.find((p) => p.id === id)

const author = computed(() => byId(reveal.value.authorId))
const points = computed(() => reveal.value.points)

const outcomeText = computed(() => ({
  mixed: 'Some of you knew it! The author and everyone who guessed right get 3 points.',
  all: 'Everybody guessed it - too obvious! The author gets 0, everyone else 2.',
  none: 'Nobody guessed it - too mysterious! The author gets 0, everyone else 2.',
}[reveal.value.outcome]))

// "before": the standing without this round's points and correct guesses
const before = computed(() =>
  game.value.standing
    .map((s) => {
      const guessedNow = reveal.value.votes.some((v) => v.voterId === s.playerId && v.votedForId === reveal.value.authorId)
      return { ...s, points: s.points - (points.value[s.playerId] ?? 0), guessed: s.guessed - (guessedNow ? 1 : 0) }
    })
    .sort(byRanking),
)
const shown = ref(before.value)
const showGains = ref(false)
let timer = null
onMounted(() => {
  // a short pause, then the points are added and the rows slide into place
  timer = setTimeout(() => { shown.value = game.value.standing; showGains.value = true }, 1200)
})
onBeforeUnmount(() => clearTimeout(timer))

const isLast = computed(() => reveal.value.number >= game.value.totalRounds)

const guessedRight = (vote) => vote.votedForId === reveal.value.authorId
</script>

<template>
  <section>
    <p class="muted">Song {{ reveal.number }} of {{ game.totalRounds }}</p>

    <div class="song">
      <img v-if="reveal.song.albumArt" :src="reveal.song.albumArt" alt="" class="cover" />
      <div v-else class="cover placeholder">&#9835;</div>
      <div>
        <div class="title">{{ reveal.song.title }}</div>
        <div class="muted">{{ reveal.song.artist }}</div>
      </div>
    </div>

    <div class="author" v-if="author">
      Added by
      <Avatar :avatar="author.avatar" :size="32" />
      <strong>{{ author.nickname }}</strong>
    </div>
    <p class="muted">{{ outcomeText }}</p>

    <h2>The votes</h2>
    <ul class="votes">
      <li v-for="v in reveal.votes" :key="v.voterId">
        <Avatar :avatar="byId(v.voterId)?.avatar" :size="28" />
        {{ byId(v.voterId)?.nickname }}
        <span class="arrow">&rarr;</span>
        {{ byId(v.votedForId)?.nickname }}
        <span :class="guessedRight(v) ? 'right' : 'wrong'">{{ guessedRight(v) ? '✓' : '✗' }}</span>
      </li>
      <li v-if="!reveal.votes.length" class="muted">Nobody voted.</li>
    </ul>

    <h2>Standing</h2>
    <StandingList :standing="shown" :players="players" :me-id="session.me.id" :gains="showGains ? points : null" />

    <p v-if="game.phase === 'reveal'" class="muted next">
      {{ isLast ? 'That was the last song! The final results come when it ends.' : 'The next song is about to start...' }}
    </p>
  </section>
</template>

<style scoped>
.song {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin: 0.5rem 0 1rem;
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
.title {
  font-size: 1.2rem;
  font-weight: 700;
}
.author {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 1.1rem;
}
.votes {
  list-style: none;
  padding: 0;
  margin: 0;
}
.votes li {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.2rem 0;
}
.arrow {
  opacity: 0.5;
}
.right {
  color: var(--green);
  font-weight: 700;
}
.wrong {
  color: #e5484d;
}
.next {
  text-align: center;
}
</style>
