/**
 * SQLite connection helper — opens DB, ensures data dir, auto-runs migrations.
 * Uses better-sqlite3 (synchronous). Migrations tracked in `migrations` table.
 */

import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'

/** Open (or create) the database, ensuring the data directory exists */
export function openDb(dbPath) {
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  return db
}

/** Run all pending migrations from the migrations directory (idempotent) */
export function runMigrations(db, migrationsDir) {
  // Ensure migrations table exists before querying it
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)

  const applied = new Set(
    db.prepare('SELECT id FROM migrations').all().map((r) => r.id)
  )

  if (!fs.existsSync(migrationsDir)) {
    console.warn(`[DB] Migrations directory not found: ${migrationsDir}`)
    return
  }

  const files = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort()

  for (const file of files) {
    if (applied.has(file)) continue

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
    console.log(`[DB] Applying migration: ${file}`)

    try {
      db.exec(sql)
    } catch (err) {
      // Tolerate "duplicate column" errors — migration already partially applied
      if (!err.message?.includes('duplicate column')) throw err
      console.warn(`[DB] Migration ${file} skipped partial re-apply: ${err.message}`)
    }
    db.prepare('INSERT INTO migrations (id) VALUES (?)').run(file)
  }
}

// Singleton DB instance holder
let _db = null

/** Initialise the database: open + run migrations */
export function initDb(dbPath, migrationsDir) {
  if (_db) return _db
  _db = openDb(dbPath)
  runMigrations(_db, migrationsDir)
  console.log(`[DB] Ready: ${dbPath}`)
  return _db
}

/** Get the current DB instance (must call initDb first) */
export function getDb() {
  if (!_db) throw new Error('Database not initialised — call initDb() first')
  return _db
}

/** Close the DB (for clean shutdown) */
export function closeDb() {
  if (_db) {
    _db.close()
    _db = null
  }
}
