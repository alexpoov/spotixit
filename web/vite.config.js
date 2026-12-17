// web/vite.config.js
// Config of Vite, the dev server + bundler of the frontend.
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue()],
  server: {
    // In development the page is served by Vite on :5173 and the API lives on
    // :3000. The proxy forwards every /api/... request to the backend, so the
    // browser sees a single origin (no CORS problems) - just like nginx will
    // do in production.
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
})
