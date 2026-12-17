// web/src/main.js
// Entry point of the frontend: builds the Vue app, plugs in the router and the
// store (Pinia), and mounts it into <div id="app"> of index.html.

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import './style.css'
import App from './App.vue'
import { useSessionStore } from './stores/session.js'
import HomeView from './views/HomeView.vue'
import NewGameView from './views/NewGameView.vue'
import JoinView from './views/JoinView.vue'
import RoomView from './views/RoomView.vue'

// Router: maps URLs to "view" components (Flask: `@app.route`, but in the browser).
// BASE_URL makes it work under /spotixit/ in production.
const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', component: HomeView },
    { path: '/new', component: NewGameView },
    { path: '/join', component: JoinView },
    { path: '/room', component: RoomView },
  ],
})

const pinia = createPinia()
const app = createApp(App)
app.use(pinia).use(router)

// Navigation guard: runs before every page change.
router.beforeEach(async (to) => {
  const session = useSessionStore()
  // On the first navigation, check if a saved session exists (this is what makes
  // a page refresh land you back in your room).
  if (!session.ready) await session.init()

  if (to.path === '/room' && !session.inRoom) return '/'
  if (['/', '/new', '/join'].includes(to.path) && session.inRoom) return '/room'
})

app.mount('#app')
