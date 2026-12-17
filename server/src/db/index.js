// server/src/db/index.js
// Opens the SQLite database and applies the SQL migrations.
//
// A "migration" is a numbered .sql file (migrations/001_init.sql, 002_...).
// We remember which ones were already applied in the table `schema_migrations`
// and run only the new ones. This is what Flask-Migrate / Alembic does for you
// in Flask; here it is ~20 lines, so you can see exactly how it works.

import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const MIGRATIONS_DIR = path.join(here, '..', '..', 'migrations')

/**
 * Opens a database and brings its schema up to date.
 * @param {string} file path of the db file, or ':memory:' (used by the tests)
 */
export function openDatabase(file) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true })
  }
  const db = new Database(file)

  // WAL = a faster journal mode that lets reads happen during a write.
  db.pragma('journal_mode = WAL')
  // SQLite does NOT enforce foreign keys unless you ask it to, every connection.
  db.pragma('foreign_keys = ON')

  runMigrations(db)
  return db
}

function runMigrations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name       TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`)

  const applied = new Set(
    db.prepare('SELECT name FROM schema_migrations').all().map((row) => row.name),
  )

  // Sorted file names = the order of the numbers (001, 002, ...).
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()

  for (const name of files) {
    if (applied.has(name)) continue
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8')

    // A transaction makes the migration all-or-nothing: if one statement
    // fails, nothing from this file stays in the database.
    db.transaction(() => {
      db.exec(sql)
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(name, Date.now())
    })()
    console.log(`migration applied: ${name}`)
  }
}

// One shared connection for the whole app, opened on first use.
// (Lazy, so importing this file in a test does not create a database file.)
let shared = null
export function getDb() {
  if (!shared) {
    const file = process.env.DB_PATH || path.join(here, '..', '..', 'data', 'spotixit.db')
    shared = openDatabase(file)
  }
  return shared
}
