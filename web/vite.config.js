// web/vite.config.js
// Config of Vite, the dev server + bundler of the frontend.
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// In production the site lives under https://alexpoov.com/spotixit/, so every
// built URL (scripts, css, api calls, router) must start with /spotixit/.
// `command` is "serve" for `npm run dev` and "build" for `npm run build`.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/spotixit/' : '/',
  plugins: [vue()],
  server: {
    // Listen on the IPv4 address 127.0.0.1 explicitly. By default Vite binds
    // to "localhost", which on many machines means IPv6 only ([::1]), and then
    // http://127.0.0.1:5173 is refused. We need 127.0.0.1 because Spotify
    // redirects there and the login cookies must match.
    host: '127.0.0.1',
    // In development the page is served by Vite on :5173 and the API lives on
    // :3000. The proxy forwards every /api/... request to the backend, so the
    // browser sees a single origin (no CORS problems) - just like nginx will
    // do in production.
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
}))
