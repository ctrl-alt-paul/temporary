/**
 * Shared loadPrompt(key, fallback) — returns the current-version
 * content_body for an os_definitions row, or the fallback when the
 * key is missing / has no version / the repo throws.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let loader: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-promptLoader-'))
  const dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  loader = await import('../server/services/promptLoader.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

describe('loadPrompt', () => {
  it('returns the seeded content for persona/stitch', () => {
    const body = loader.loadPrompt('persona/stitch', 'FALLBACK')
    expect(body).not.toBe('FALLBACK')
    expect(body).toMatch(/Stitch/)
  })

  it('returns the seeded content for task-prompt/stitch/review', () => {
    const body = loader.loadPrompt('task-prompt/stitch/review', 'FALLBACK')
    expect(body).toMatch(/project_path/)
  })

  it('returns fallback when the key does not exist', () => {
    const body = loader.loadPrompt('persona/nonexistent', 'DEFAULT_TEXT')
    expect(body).toBe('DEFAULT_TEXT')
  })

  it('defaults fallback to empty string when omitted', () => {
    const body = loader.loadPrompt('persona/still-nonexistent')
    expect(body).toBe('')
  })
})
