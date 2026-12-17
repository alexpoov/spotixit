<!--
  StandingList.vue - the ranking. When the order changes, rows slide to their
  new places (<TransitionGroup> animates moved items). `gains` (optional) shows
  "+3" badges for the points just earned.
-->
<script setup>
import { computed } from 'vue'
import Avatar from './Avatar.vue'
import { sameRank } from '../lib/standing.js'

const props = defineProps({
  standing: { type: Array, required: true },  // [{ playerId, points, guessed }] best first
  players: { type: Array, required: true },
  meId: { type: Number, required: true },
  gains: { type: Object, default: null },     // { playerId: points of the last round }
})

const rows = computed(() => props.standing.map((row, index) => ({
  ...row,
  player: props.players.find((p) => p.id === row.playerId),
  // equal points AND equal guessed songs = equal rank (1, 1, 3 ...)
  rank: props.standing.findIndex((r) => sameRank(r, row)) + 1,
  gain: props.gains?.[row.playerId] ?? 0,
  index,
})).filter((row) => row.player))
</script>

<template>
  <TransitionGroup name="flip" tag="ol" class="standing">
    <li v-for="row in rows" :key="row.playerId" :class="{ me: row.playerId === meId }">
      <span class="rank">{{ row.rank }}</span>
      <Avatar :avatar="row.player.avatar" :size="36" />
      <span class="name">{{ row.player.nickname }}</span>
      <span v-if="row.gain > 0" class="gain">+{{ row.gain }}</span>
      <strong class="points">{{ row.points }}</strong>
      <span class="guessed muted">({{ row.guessed }} guessed)</span>
    </li>
  </TransitionGroup>
</template>

<style scoped>
.standing {
  list-style: none;
  padding: 0;
  margin: 0;
  position: relative;
}
li {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.4rem 0.5rem;
  border-radius: 10px;
}
li.me {
  background: rgba(29, 185, 84, 0.15);
}
.rank {
  width: 1.4rem;
  text-align: center;
  opacity: 0.6;
}
.name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gain {
  color: var(--green);
  font-weight: 700;
  animation: pop 0.5s ease-out;
}
.points {
  min-width: 1.6rem;
  text-align: right;
}
.guessed {
  min-width: 5.2rem;
  font-size: 0.8rem;
  white-space: nowrap;
}
/* rows slide to their new place when the order changes */
.flip-move {
  transition: transform 0.7s ease;
}
@keyframes pop {
  from { transform: scale(0.3); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
</style>
