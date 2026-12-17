// web/src/main.js
// Entry point of the frontend: builds the Vue app, plugs in the router and the
// store (Pinia), and mounts it into <div id="app"> of index.html.

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import './style.css'
import App from './App.vue'
import HomeView from './views/HomeView.vue'

// Router: maps URLs to "view" components (Flask: `@app.route`, but in the browser).
const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: '/', component: HomeView }],
})

createApp(App).use(createPinia()).use(router).mount('#app')
