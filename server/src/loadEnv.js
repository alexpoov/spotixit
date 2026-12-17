// server/src/loadEnv.js
// Loads server/.env into process.env. It is a separate file because of how ES
// modules work: all `import`s run BEFORE the importing file's own code. If
// index.js called dotenv.config() itself, other modules would already have been
// evaluated without the variables. Importing this file FIRST fixes the order.

import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(here, '..', '.env'), quiet: true })
