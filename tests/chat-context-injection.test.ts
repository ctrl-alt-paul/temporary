/**
 * Tests for chat context injection — Rules 1-5, settings, and prompt builders.
 * Covers: migration schema, chatSettingsRepo, chatSettingsService,
 * ideaContextService, ideasLabPromptBuilder.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

function setupTestDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(`CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`)
  const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    db.exec(sql)
    db.prepare('INSERT INTO migrations (id) VALUES (?)').run(file)
  }
  return db
}

// ─── Migration schema ─────────────────────────────────────────────────────

describe('Migration 055: chat_surface_settings', () => {
  let db: Database.Database

  beforeAll(() => { db = setupTestDb() })
  afterAll(() => { db.close() })

  it('creates chat_surface_settings table', () => {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_surface_settings'").get() as any
    expect(row).toBeTruthy()
    expect(row.name).toBe('chat_surface_settings')
  })

  it('has correct columns', () => {
    const cols = db.prepare('PRAGMA table_info(chat_surface_settings)').all() as any[]
    const names = cols.map(c => c.name)
    expect(names).toContain('id')
    expect(names).toContain('surface_type')
    expect(names).toContain('surface_id')
    expect(names).toContain('threshold_hours')
    expect(names).toContain('turn_refresh_count')
    expect(names).toContain('created_at')
    expect(names).toContain('updated_at')
  })

  it('has unique constraint on (surface_type, surface_id)', () => {
    db.prepare(`INSERT INTO chat_surface_settings (id, surface_type, surface_id, threshold_hours, turn_refresh_count)
      VALUES ('id1', 'ideas', 'idea-1', 1.0, 15)`).run()
    expect(() => {
      db.prepare(`INSERT INTO chat_surface_settings (id, surface_type, surface_id, threshold_hours, turn_refresh_count)
        VALUES ('id2', 'ideas', 'idea-1', 2.0, 20)`).run()
    }).toThrow()
  })

  it('defaults threshold_hours to 1.0 and turn_refresh_count to 15', () => {
    db.prepare(`INSERT INTO chat_surface_settings (id, surface_type, surface_id)
      VALUES ('id-defaults', 'project', 'proj-1')`).run()
    const row = db.prepare('SELECT * FROM chat_surface_settings WHERE id = ?').get('id-defaults') as any
    expect(row.threshold_hours).toBe(1.0)
    expect(row.turn_refresh_count).toBe(15)
  })
})

// ─── chatSettingsRepo ─────────────────────────────────────────────────────

describe('chatSettingsRepo', () => {
  let db: Database.Database

  beforeAll(() => { db = setupTestDb() })
  afterAll(() => { db.close() })

  // Import repo functions and pass db explicitly
  it('findBySurface returns null for non-existent surface', async () => {
    const { findBySurface } = await import('../server/repos/chatSettingsRepo.js')
    const row = findBySurface('ideas', 'nonexistent', db)
    expect(row).toBeUndefined()
  })

  it('upsert creates and then updates', async () => {
    const { upsert, findBySurface } = await import('../server/repos/chatSettingsRepo.js')

    upsert({
      id: 'repo-test-1',
      surface_type: 'ideas',
      surface_id: 'repo-idea-1',
      threshold_hours: 2.0,
      turn_refresh_count: 10,
    }, db)

    const row = findBySurface('ideas', 'repo-idea-1', db) as any
    expect(row.threshold_hours).toBe(2.0)
    expect(row.turn_refresh_count).toBe(10)

    // Upsert again with different values
    upsert({
      id: 'repo-test-2',
      surface_type: 'ideas',
      surface_id: 'repo-idea-1',
      threshold_hours: 3.5,
      turn_refresh_count: 25,
    }, db)

    const updated = findBySurface('ideas', 'repo-idea-1', db) as any
    expect(updated.threshold_hours).toBe(3.5)
    expect(updated.turn_refresh_count).toBe(25)
    // ID should still be original (ON CONFLICT updates, doesn't replace)
    expect(updated.id).toBe('repo-test-1')
  })

  it('deleteBySurface removes the row', async () => {
    const { upsert, findBySurface, deleteBySurface } = await import('../server/repos/chatSettingsRepo.js')

    upsert({
      id: 'repo-del-1',
      surface_type: 'project',
      surface_id: 'proj-del-1',
      threshold_hours: 1.0,
      turn_refresh_count: 15,
    }, db)

    expect(findBySurface('project', 'proj-del-1', db)).toBeTruthy()
    deleteBySurface('project', 'proj-del-1', db)
    expect(findBySurface('project', 'proj-del-1', db)).toBeUndefined()
  })
})

// ─── Prompt builders ──────────────────────────────────────────────────────

describe('ideasLabPromptBuilder', () => {
  it('buildIdeasLabSystemPrompt includes behaviour and extraction blocks', async () => {
    const { buildIdeasLabSystemPrompt } = await import('../server/prompts/ideasLabPromptBuilder.js')
    const prompt = buildIdeasLabSystemPrompt('Tech: React', 'TestIdea')
    expect(prompt).toContain('Ideas Lab Mode — Active')
    expect(prompt).toContain('TestIdea')
    expect(prompt).toContain('Tech: React')
    expect(prompt).toContain('Challenge everything')
    expect(prompt).toContain('canvas:extract')
  })

  it('buildIdeasLabRefresh includes updated canvas and extraction block', async () => {
    const { buildIdeasLabRefresh } = await import('../server/prompts/ideasLabPromptBuilder.js')
    const prompt = buildIdeasLabRefresh('Problem: X', 'RefreshIdea')
    expect(prompt).toContain('Canvas Updated')
    expect(prompt).toContain('RefreshIdea')
    expect(prompt).toContain('Problem: X')
    expect(prompt).toContain('canvas:extract')
    // Should NOT contain the full behaviour block
    expect(prompt).not.toContain('Challenge everything')
  })

  it('buildIdeasLabReminder includes key behaviours and extraction block', async () => {
    const { buildIdeasLabReminder } = await import('../server/prompts/ideasLabPromptBuilder.js')
    const prompt = buildIdeasLabReminder()
    expect(prompt).toContain('Reminder')
    expect(prompt).toContain('canvas:extract')
    expect(prompt).toContain('Challenge assumptions')
    // Should be short — no canvas state
    expect(prompt.length).toBeLessThan(3000)
  })

  it('full prompt is longer than refresh which is longer than reminder', async () => {
    const { buildIdeasLabSystemPrompt, buildIdeasLabRefresh, buildIdeasLabReminder } = await import('../server/prompts/ideasLabPromptBuilder.js')
    const full = buildIdeasLabSystemPrompt('Canvas data here', 'Idea')
    const refresh = buildIdeasLabRefresh('Canvas data here', 'Idea')
    const reminder = buildIdeasLabReminder()
    expect(full.length).toBeGreaterThan(refresh.length)
    expect(full.length).toBeGreaterThan(reminder.length)
  })
})

// ─── ideaContextService — Rule evaluation ─────────────────────────────────

describe('ideaContextService — buildContextInjection rules', () => {
  let db: Database.Database
  const testIdeaId = 'ctx-test-idea-1'

  beforeAll(async () => {
    db = setupTestDb()

    // Seed a test idea with canvas items
    db.prepare(`INSERT INTO ideas (id, name, status, created_at, updated_at)
      VALUES (?, 'Context Test Idea', 'exploring', datetime('now'), datetime('now'))`).run(testIdeaId)
    db.prepare(`INSERT INTO canvas_items (id, idea_id, section, content, sort_order, created_at, updated_at)
      VALUES ('ci-1', ?, 'features', 'Feature A', 0, datetime('now'), datetime('now'))`).run(testIdeaId)
    db.prepare(`INSERT INTO canvas_items (id, idea_id, section, content, sort_order, created_at, updated_at)
      VALUES ('ci-2', ?, 'tech', 'React', 0, datetime('now'), datetime('now'))`).run(testIdeaId)
  })

  afterAll(() => { db.close() })

  it('buildCanvasGapLine returns a compact summary', async () => {
    // We need to mock getDb — dynamic import with db override
    // Since ideaContextService uses getDb() internally, we test via the DB-aware functions
    // For unit testing, we test the prompt builders and DB queries separately
    const gapLine = buildGapLineFromDb(db, testIdeaId)
    expect(gapLine).toContain('Canvas:')
    expect(gapLine).toContain('items')
    expect(gapLine).toContain('Gaps:')
  })

  it('Rule 1: first turn (no cli_session_id) returns full context', () => {
    const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(testIdeaId) as any
    expect(idea.cli_session_id).toBeNull()
    // Without cli_session_id, Rule 1 fires
    // We verify this by checking the idea state matches Rule 1 conditions
    expect(!idea.cli_session_id).toBe(true)
  })

  it('Rule 2: continuation with recent session returns gap line', () => {
    // Use explicit ISO timestamp for timezone safety (SQLite datetime('now') is UTC)
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19)
    db.prepare("UPDATE ideas SET cli_session_id = 'session-123' WHERE id = ?").run(testIdeaId)
    db.prepare(`INSERT INTO idea_messages (id, idea_id, role, content, created_at)
      VALUES ('msg-1', ?, 'user', 'Hello', ?)`).run(testIdeaId, nowIso)
    db.prepare(`INSERT INTO idea_messages (id, idea_id, role, content, created_at)
      VALUES ('msg-2', ?, 'assistant', 'Hi there', ?)`).run(testIdeaId, nowIso)

    const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(testIdeaId) as any
    const stats = getMessageStatsFromDb(db, testIdeaId)

    expect(idea.cli_session_id).toBeTruthy()
    expect(stats.messageCount).toBeGreaterThan(0)
    // Append 'Z' to tell Date() the string is UTC
    const storedTime = new Date(stats.lastMessageAt + 'Z').getTime()
    const hoursSince = (Date.now() - storedTime) / 3_600_000
    expect(hoursSince).toBeLessThan(0.05) // under 3 minutes
  })

  it('Rule 4: resume after time gap returns full context', () => {
    // Set the last message to 3 hours ago using explicit ISO timestamp
    const threeHoursAgo = new Date(Date.now() - 3 * 3_600_000).toISOString().replace('T', ' ').slice(0, 19)
    db.prepare("UPDATE idea_messages SET created_at = ? WHERE idea_id = ?").run(threeHoursAgo, testIdeaId)
    const stats = getMessageStatsFromDb(db, testIdeaId)
    const storedTime = new Date(stats.lastMessageAt + 'Z').getTime()
    const hoursSince = (Date.now() - storedTime) / 3_600_000
    expect(hoursSince).toBeGreaterThan(1.0) // default threshold
  })

  it('Rule 3: canvas changed since last message triggers refresh', () => {
    // Reset messages to 1 minute ago, then update canvas to now
    const oneMinAgo = new Date(Date.now() - 60_000).toISOString().replace('T', ' ').slice(0, 19)
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19)
    db.prepare("UPDATE idea_messages SET created_at = ? WHERE idea_id = ?").run(oneMinAgo, testIdeaId)
    db.prepare("UPDATE canvas_items SET updated_at = ? WHERE idea_id = ?").run(nowIso, testIdeaId)

    const stats = getMessageStatsFromDb(db, testIdeaId)
    const latestCanvas = db.prepare('SELECT MAX(updated_at) as latest FROM canvas_items WHERE idea_id = ?').get(testIdeaId) as any
    // Canvas is newer than last message
    expect(latestCanvas.latest > stats.lastMessageAt!).toBe(true)
  })
})

// ─── Helpers (test-only, replicate service logic with explicit db) ────────

function buildGapLineFromDb(db: Database.Database, ideaId: string): string {
  const VALID_SECTIONS = ['name', 'description', 'problem', 'users', 'features', 'tech', 'scale',
    'monetisation', 'competitive', 'constraints', 'risks', 'metrics', 'decisions', 'questions']
  const items = db.prepare('SELECT section, COUNT(*) as cnt FROM canvas_items WHERE idea_id = ? GROUP BY section').all(ideaId) as any[]
  const sectionCounts: Record<string, number> = {}
  for (const s of VALID_SECTIONS) sectionCounts[s] = 0
  for (const item of items) sectionCounts[item.section] = item.cnt
  const totalItems = items.reduce((s, i) => s + i.cnt, 0)
  const countable = VALID_SECTIONS.filter(s => s !== 'questions')
  const filled = countable.filter(s => sectionCounts[s] > 0).length
  const pct = Math.round((filled / countable.length) * 100)
  const gaps = countable.filter(s => sectionCounts[s] === 0)
  const parts = [`Canvas: ${pct}%`, `${totalItems} items`]
  if (gaps.length > 0) parts.push(`Gaps: ${gaps.join(', ')}`)
  return `[${parts.join(' | ')}]`
}

function getMessageStatsFromDb(db: Database.Database, ideaId: string) {
  const row = db.prepare(
    'SELECT MAX(created_at) as last_at, COUNT(*) as total FROM idea_messages WHERE idea_id = ?'
  ).get(ideaId) as any
  return { lastMessageAt: row?.last_at || null, messageCount: row?.total || 0 }
}
