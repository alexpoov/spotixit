<!--
  FinalPanel.vue - the end of the game: the winner, the final standing, the
  awards and the link to the playlist (to keep as a memory).
  The awards are calculated by the server (server/src/game/awards.js).
-->
<script setup>
import { ref, computed } from 'vue'
import { useSessionStore } from '../stores/session.js'
import StandingList from './StandingList.vue'
import Avatar from './Avatar.vue'
import PlaylistCover from './PlaylistCover.vue'
import { sameRank } from '../lib/standing.js'

const session = useSessionStore()
const game = computed(() => session.room.game)
const players = computed(() => session.room.players)
const byId = (id) => players.value.find((p) => p.id === id)

// The winner is first in the standing: most points, and with equal points the one who guessed more songs.
// Only players equal in BOTH share the win. Nobody "wins" with 0 points.
const winners = computed(() => {
  const top = game.value.standing[0]
  if (!top || top.points === 0) return []
  return game.value.standing.filter((s) => sameRank(s, top)).map((s) => byId(s.playerId)).filter(Boolean)
})

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// One card per award that was given. `entries` is a list of winners, each with a line of detail.
const awards = computed(() => {
  const a = game.value.awards
  if (!a) return []
  const cards = []
  if (a.bestGuesser.length) {
    cards.push({
      key: 'best', icon: '🎯', title: 'Best guesser',
      entries: a.bestGuesser.map((w) => ({ ids: [w.playerId], text: `${plural(w.correct, 'correct guess')} of ${w.votes}` })),
    })
  }
  if (a.sneakiest.length) {
    cards.push({
      key: 'sneaky', icon: '🕵️', title: 'Sneakiest one',
      entries: a.sneakiest.map((w) => ({ ids: [w.playerId], text: `recognised only ${plural(w.caught, 'time')}, fooled ${w.fooled}` })),
    })
  }
  if (a.twins.length) {
    cards.push({
      key: 'twins', icon: '👯', title: 'Twins',
      entries: a.twins.map((w) => {
        const [x, y] = w.playerIds.map((id) => byId(id)?.nickname ?? '?')
        return {
          ids: w.playerIds,
          text: `${x}'s songs were taken for ${y}'s ${plural(w.aTakenForB, 'time')}, and ${y}'s for ${x}'s ${plural(w.bTakenForA, 'time')}`,
        }
      }),
    })
  }
  if (a.atLeastYouTried.length) {
    cards.push({
      key: 'tried', icon: '🙈', title: 'At least you tried',
      entries: a.atLeastYouTried.map((w) => ({ ids: [w.playerId], text: `${plural(w.correct, 'correct guess')} of ${w.votes}` })),
    })
  }
  return cards
})

// ---- copy the playlist link ----
const copied = ref(false)
const linkInput = ref(null)

async function copyLink() {
  try {
    await navigator.clipboard.writeText(session.room.playlistUrl)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch {
    // The clipboard is only available on https pages (and localhost); otherwise select the text so it can be copied by hand.
    linkInput.value?.select()
  }
}
</script>

<template>
  <section>
    <h1>The game is over</h1>

    <div v-if="winners.length" class="winners">
      <div class="trophy">🏆</div>
      <div v-for="w in winners" :key="w.id" class="winner">
        <Avatar :avatar="w.avatar" :size="56" />
        <strong>{{ w.nickname }}</strong>
      </div>
      <p class="muted">{{ winners.length > 1 ? 'share the win!' : 'wins!' }}</p>
    </div>

    <h2>Final standing</h2>
    <StandingList :standing="game.standing" :players="players" :me-id="session.me.id" />

    <h2 v-if="awards.length">Awards</h2>
    <div v-for="card in awards" :key="card.key" class="award">
      <div class="award-title">{{ card.icon }} {{ card.title }}</div>
      <div v-for="(entry, i) in card.entries" :key="i" class="entry">
        <span class="who">
          <template v-for="(id, j) in entry.ids" :key="id">
            <span v-if="j > 0" class="amp">&amp;</span>
            <Avatar v-if="byId(id)" :avatar="byId(id).avatar" :size="28" />
            <strong>{{ byId(id)?.nickname }}</strong>
          </template>
        </span>
        <span class="muted detail">{{ entry.text }}</span>
      </div>
    </div>

    <div v-if="session.room.playlistUrl" class="playlist">
      <h2>Keep the music from tonight</h2>
      <PlaylistCover v-if="session.room.playlistCover" />
      <a class="button primary" :href="session.room.playlistUrl" target="_blank" rel="noopener">Open the playlist in Spotify</a>
      <div class="copy">
        <input ref="linkInput" :value="session.room.playlistUrl" readonly aria-label="Playlist link" @focus="$event.target.select()" />
        <button type="button" @click="copyLink">{{ copied ? 'Copied!' : 'Copy' }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.winners {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 1rem;
  border-radius: 16px;
  background: rgba(29, 185, 84, 0.15);
  text-align: center;
}
.trophy {
  font-size: 3rem;
  width: 100%;
}
.winner {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 1.3rem;
}
.winners p {
  width: 100%;
  margin: 0;
}
.award {
  padding: 0.75rem;
  margin-bottom: 0.6rem;
  border: 1px solid rgba(127, 127, 127, 0.35);
  border-radius: 14px;
}
.award-title {
  font-weight: 700;
  margin-bottom: 0.3rem;
}
.entry {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  padding: 0.25rem 0;
}
.who {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.amp {
  opacity: 0.5;
}
.detail {
  font-size: 0.85rem;
}
.playlist {
  margin-top: 1.5rem;
  text-align: center;
}
.copy {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.75rem;
}
.copy input {
  flex: 1;
  min-width: 0;
  font: inherit;
  font-size: 0.8rem;
  padding: 0.5rem;
  border: 1px solid rgba(127, 127, 127, 0.5);
  border-radius: 10px;
  background: transparent;
  color: inherit;
}
</style>
