<!--
  AvatarPicker.vue - a grid of avatars to choose from.
  Used with v-model: <AvatarPicker v-model="avatar" /> keeps `avatar` in sync.
-->
<script setup>
import { ref, onMounted } from 'vue'
import { api } from '../lib/api.js'
import Avatar from './Avatar.vue'

// v-model on a component = a prop called modelValue + an event update:modelValue.
const model = defineModel({ type: String, default: '' })

const avatars = ref([])

onMounted(async () => {
  try {
    avatars.value = (await api('GET', '/avatars')).avatars
    // Nothing chosen yet: start with a random one, so a lazy player is fine too.
    if (!model.value && avatars.value.length) {
      model.value = avatars.value[Math.floor(Math.random() * avatars.value.length)]
    }
  } catch {
    // no list = the server picks a random avatar for us
  }
})
</script>

<template>
  <div class="picker">
    <button
      v-for="a in avatars"
      :key="a"
      type="button"
      class="choice"
      :class="{ selected: a === model }"
      @click="model = a"
    >
      <Avatar :avatar="a" :size="44" />
    </button>
  </div>
</template>

<style scoped>
.picker {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(52px, 1fr));
  gap: 6px;
}
.choice {
  padding: 4px;
  border: 2px solid transparent;
  border-radius: 12px;
  background: none;
  cursor: pointer;
}
.choice.selected {
  border-color: #1db954;
}
</style>
