// server/src/routes/avatars.js
// GET /api/avatars              -> the list of avatars to choose from
// GET /api/avatars/files/<name> -> the image files themselves

import { Router } from 'express'
import express from 'express'
import { listAvatars } from '../game/avatars.js'

export function createAvatarsRouter({ config }) {
  const router = Router()
  router.get('/', (req, res) => res.json({ avatars: listAvatars(config.avatarsDir) }))
  // express.static serves a folder as-is (like Flask's static folder). Avatars never change, so browsers may cache them.
  router.use('/files', express.static(config.avatarsDir, { maxAge: '7d', fallthrough: false }))
  return router
}
