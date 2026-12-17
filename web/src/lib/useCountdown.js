// web/src/lib/useCountdown.js
// A "composable": a function that bundles reactive state + lifecycle for reuse
// in components (Vue's alternative to mixins / base classes).
//
// useCountdown(() => deadlineAt) gives a ref with the milliseconds left until
// the deadline, measured with the SERVER's clock, updated four times a second.

import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useSessionStore } from '../stores/session.js'

export function useCountdown(getDeadline) {
  const session = useSessionStore()
  const remainingMs = ref(0)
  let timer = null

  const update = () => { remainingMs.value = Math.max(0, getDeadline() - session.serverNow()) }

  onMounted(() => {
    update()
    timer = setInterval(update, 250)
  })
  onBeforeUnmount(() => clearInterval(timer))

  return remainingMs
}
