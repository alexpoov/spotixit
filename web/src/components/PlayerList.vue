<!--
  PlayerList.vue - who is in the room. Shows an online dot, optionally a
  "locked" tick, and (for the Host) a Remove button next to the others,
  and optionally a pencil on your own row (the parent opens the editor).
-->
<script setup>
import Avatar from './Avatar.vue'

defineProps({
  players: { type: Array, required: true },
  meId: { type: Number, required: true },
  showLocked: { type: Boolean, default: false },
  canRemove: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: false }, // show a pencil on your own row
})

// `emit` sends an event up to the parent, which decides what to do.
const emit = defineEmits(['remove', 'edit'])
</script>

<template>
  <ul class="players">
    <li v-for="p in players" :key="p.id">
      <Avatar :avatar="p.avatar" :size="40" />
      <span class="name">
        {{ p.nickname }}
        <small v-if="p.isHost" class="muted">(host)</small>
        <small v-if="p.id === meId" class="muted">(you)</small>
        <small v-if="showLocked && p.locked" class="locked">&#10003; locked</small>
      </span>
      <button v-if="canRemove && !p.isHost && p.id !== meId" class="remove" @click="emit('remove', p)">Remove</button>
      <button
        v-if="canEdit && p.id === meId"
        class="edit"
        aria-label="Edit my name and icon"
        title="Edit my name and icon"
        @click="emit('edit')"
      >&#9998;</button>
      <span class="dot" :class="{ on: p.online }" :title="p.online ? 'online' : 'offline'"></span>
    </li>
  </ul>
</template>

<style scoped>
.players {
  list-style: none;
  padding: 0;
  margin: 0 0 1rem;
}
.players li {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.4rem 0;
}
.name {
  flex: 1;
}
.name small + small {
  margin-left: 0.3rem;
}
.locked {
  color: var(--green);
  margin-left: 0.4rem;
}
.remove {
  padding: 0.25rem 0.7rem;
  font-size: 0.8rem;
}
.edit {
  padding: 0.2rem 0.5rem;
  font-size: 1rem;
  line-height: 1;
  background: none;
  border: 1px solid #444;
  color: inherit;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #888;
}
.dot.on {
  background: #1db954;
}
</style>
