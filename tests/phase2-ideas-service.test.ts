import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

// Run migrations against an in-memory DB for testing
function setupTestDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  
  // Migrations table
  db.exec(`CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`)
  
  // Run all migrations
  const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    db.exec(sql)
    db.prepare('INSERT INTO migrations (id) VALUES (?)').run(file)
  }
  
  return db
}

describe('Phase 2: Ideas Lab database operations', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
  })

  afterAll(() => {
    db.close()
  })

  describe('Ideas CRUD', () => {
    it('can create an idea', () => {
      const id = 'test-idea-1'
      db.prepare(`INSERT INTO ideas (id, name, status, created_at, updated_at) VALUES (?, ?, 'exploring', datetime('now'), datetime('now'))`).run(id, 'Test Idea')
      const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id) as any
      expect(idea).toBeTruthy()
      expect(idea.name).toBe('Test Idea')
      expect(idea.status).toBe('exploring')
    })

    it('can list non-archived ideas', () => {
      db.prepare(`INSERT INTO ideas (id, name, status, created_at, updated_at) VALUES (?, ?, 'exploring', datetime('now'), datetime('now'))`).run('test-idea-2', 'Another Idea')
      db.prepare(`INSERT INTO ideas (id, name, status, created_at, updated_at, archived_at) VALUES (?, ?, 'killed', datetime('now'), datetime('now'), datetime('now'))`).run('test-idea-archived', 'Archived Idea')
      
      const ideas = db.prepare('SELECT * FROM ideas WHERE archived_at IS NULL').all()
      const ids = ideas.map((i: any) => i.id)
      expect(ids).toContain('test-idea-1')
      expect(ids).toContain('test-idea-2')
      expect(ids).not.toContain('test-idea-archived')
    })

    it('can update idea status', () => {
      db.prepare("UPDATE ideas SET status = 'draft' WHERE id = ?").run('test-idea-1')
      const idea = db.prepare('SELECT status FROM ideas WHERE id = ?').get('test-idea-1') as any
      expect(idea.status).toBe('draft')
    })

    it('can soft-delete (archive) an idea', () => {
      db.prepare("UPDATE ideas SET archived_at = datetime('now') WHERE id = ?").run('test-idea-2')
      const ideas = db.prepare('SELECT * FROM ideas WHERE archived_at IS NULL').all()
      expect(ideas.map((i: any) => i.id)).not.toContain('test-idea-2')
    })
  })

  describe('Messages', () => {
    it('can add a user message', () => {
      db.prepare(`INSERT INTO idea_messages (id, idea_id, role, content, created_at) VALUES (?, ?, 'user', ?, datetime('now'))`).run('msg-1', 'test-idea-1', 'I want to build an app')
      const msg = db.prepare('SELECT * FROM idea_messages WHERE id = ?').get('msg-1') as any
      expect(msg.role).toBe('user')
      expect(msg.content).toBe('I want to build an app')
    })

    it('can add an assistant message', () => {
      db.prepare(`INSERT INTO idea_messages (id, idea_id, role, content, created_at) VALUES (?, ?, 'assistant', ?, datetime('now'))`).run('msg-2', 'test-idea-1', 'Tell me more about the problem')
      const msgs = db.prepare('SELECT * FROM idea_messages WHERE idea_id = ? ORDER BY created_at').all('test-idea-1')
      expect(msgs).toHaveLength(2)
    })

    it('rejects invalid role', () => {
      expect(() => {
        db.prepare(`INSERT INTO idea_messages (id, idea_id, role, content, created_at) VALUES (?, ?, 'admin', ?, datetime('now'))`).run('msg-bad', 'test-idea-1', 'bad')
      }).toThrow()
    })

    it('cascades on idea delete', () => {
      // Create idea + message, then delete idea
      db.prepare(`INSERT INTO ideas (id, name, status, created_at, updated_at) VALUES (?, ?, 'exploring', datetime('now'), datetime('now'))`).run('cascade-test', 'Cascade Test')
      db.prepare(`INSERT INTO idea_messages (id, idea_id, role, content, created_at) VALUES (?, ?, 'user', 'test', datetime('now'))`).run('cascade-msg', 'cascade-test')
      
      db.prepare('DELETE FROM ideas WHERE id = ?').run('cascade-test')
      const msgs = db.prepare('SELECT * FROM idea_messages WHERE idea_id = ?').all('cascade-test')
      expect(msgs).toHaveLength(0)
    })
  })

  describe('Canvas Items', () => {
    it('can add a canvas item to a section', () => {
      db.prepare(`INSERT INTO canvas_items (id, idea_id, section, content, sort_order, created_at, updated_at) VALUES (?, ?, 'problem', ?, 0, datetime('now'), datetime('now'))`).run('ci-1', 'test-idea-1', 'Users struggle with bill tracking')
      const item = db.prepare('SELECT * FROM canvas_items WHERE id = ?').get('ci-1') as any
      expect(item.section).toBe('problem')
      expect(item.content).toBe('Users struggle with bill tracking')
    })

    it('can add items with priority (features)', () => {
      db.prepare(`INSERT INTO canvas_items (id, idea_id, section, content, sort_order, priority, created_at, updated_at) VALUES (?, ?, 'features', ?, 0, 'must', datetime('now'), datetime('now'))`).run('ci-2', 'test-idea-1', 'Bank account connection')
      const item = db.prepare('SELECT * FROM canvas_items WHERE id = ?').get('ci-2') as any
      expect(item.priority).toBe('must')
    })

    it('can add items with severity (risks)', () => {
      db.prepare(`INSERT INTO canvas_items (id, idea_id, section, content, sort_order, severity, created_at, updated_at) VALUES (?, ?, 'risks', ?, 0, 'high', datetime('now'), datetime('now'))`).run('ci-3', 'test-idea-1', 'CDR API might be unreliable')
      const item = db.prepare('SELECT * FROM canvas_items WHERE id = ?').get('ci-3') as any
      expect(item.severity).toBe('high')
    })

    it('can add blocking questions', () => {
      db.prepare(`INSERT INTO canvas_items (id, idea_id, section, content, sort_order, blocking, created_at, updated_at) VALUES (?, ?, 'questions', ?, 0, 1, datetime('now'), datetime('now'))`).run('ci-4', 'test-idea-1', 'Which CDR provider to use?')
      const item = db.prepare('SELECT * FROM canvas_items WHERE id = ?').get('ci-4') as any
      expect(item.blocking).toBe(1)
    })

    it('can query items by section', () => {
      const items = db.prepare('SELECT * FROM canvas_items WHERE idea_id = ? AND section = ?').all('test-idea-1', 'problem')
      expect(items).toHaveLength(1)
    })

    it('can update a canvas item', () => {
      db.prepare("UPDATE canvas_items SET content = ?, updated_at = datetime('now') WHERE id = ?").run('Updated problem statement', 'ci-1')
      const item = db.prepare('SELECT * FROM canvas_items WHERE id = ?').get('ci-1') as any
      expect(item.content).toBe('Updated problem statement')
    })

    it('can delete a canvas item', () => {
      db.prepare('DELETE FROM canvas_items WHERE id = ?').run('ci-4')
      const item = db.prepare('SELECT * FROM canvas_items WHERE id = ?').get('ci-4')
      expect(item).toBeUndefined()
    })

    it('cascades on idea delete', () => {
      db.prepare(`INSERT INTO ideas (id, name, status, created_at, updated_at) VALUES (?, ?, 'exploring', datetime('now'), datetime('now'))`).run('canvas-cascade', 'Canvas Cascade')
      db.prepare(`INSERT INTO canvas_items (id, idea_id, section, content, sort_order, created_at, updated_at) VALUES (?, ?, 'problem', 'test', 0, datetime('now'), datetime('now'))`).run('cc-item', 'canvas-cascade')
      
      db.prepare('DELETE FROM ideas WHERE id = ?').run('canvas-cascade')
      const items = db.prepare('SELECT * FROM canvas_items WHERE idea_id = ?').all('canvas-cascade')
      expect(items).toHaveLength(0)
    })

    it('source_message_id FK sets null when message deleted', () => {
      db.prepare(`INSERT INTO idea_messages (id, idea_id, role, content, created_at) VALUES (?, ?, 'user', 'test', datetime('now'))`).run('src-msg', 'test-idea-1')
      db.prepare(`INSERT INTO canvas_items (id, idea_id, section, content, sort_order, source_message_id, created_at, updated_at) VALUES (?, ?, 'tech', 'React', 0, 'src-msg', datetime('now'), datetime('now'))`).run('ci-fk', 'test-idea-1')
      
      db.prepare('DELETE FROM idea_messages WHERE id = ?').run('src-msg')
      const item = db.prepare('SELECT * FROM canvas_items WHERE id = ?').get('ci-fk') as any
      expect(item.source_message_id).toBeNull()
    })
  })

  describe('Briefs', () => {
    it('can create a brief from an idea', () => {
      const content = JSON.stringify({ name: 'Test', problem: 'Users struggle' })
      db.prepare(`INSERT INTO briefs (id, idea_id, version, status, content_json, created_at) VALUES (?, ?, 1, 'draft', ?, datetime('now'))`).run('brief-1', 'test-idea-1', content)
      const brief = db.prepare('SELECT * FROM briefs WHERE id = ?').get('brief-1') as any
      expect(brief.status).toBe('draft')
      expect(JSON.parse(brief.content_json).problem).toBe('Users struggle')
    })

    it('can approve a brief', () => {
      db.prepare("UPDATE briefs SET status = 'approved', approved_at = datetime('now'), approved_by = 'CEO' WHERE id = ?").run('brief-1')
      const brief = db.prepare('SELECT * FROM briefs WHERE id = ?').get('brief-1') as any
      expect(brief.status).toBe('approved')
      expect(brief.approved_by).toBe('CEO')
    })

    it('supports versioned briefs per idea', () => {
      const content2 = JSON.stringify({ name: 'Test v2', problem: 'Updated problem' })
      db.prepare(`INSERT INTO briefs (id, idea_id, version, status, content_json, created_at) VALUES (?, ?, 2, 'draft', ?, datetime('now'))`).run('brief-2', 'test-idea-1', content2)
      const briefs = db.prepare('SELECT * FROM briefs WHERE idea_id = ? ORDER BY version').all('test-idea-1')
      expect(briefs).toHaveLength(2)
    })
  })

  describe('Departments', () => {
    it('has 6 seeded departments', () => {
      const depts = db.prepare('SELECT * FROM departments ORDER BY sort_order').all()
      expect(depts).toHaveLength(6)
    })

    it('Product and Engineering are active by default', () => {
      const active = db.prepare('SELECT * FROM departments WHERE is_active = 1').all() as any[]
      const names = active.map(d => d.name)
      expect(names).toContain('Product')
      expect(names).toContain('Engineering')
    })

    it('Design, QA, Ops, Marketing are inactive by default', () => {
      const inactive = db.prepare('SELECT * FROM departments WHERE is_active = 0').all() as any[]
      const names = inactive.map(d => d.name)
      expect(names).toContain('Design')
      expect(names).toContain('QA')
      expect(names).toContain('Ops')
      expect(names).toContain('Marketing')
    })
  })
})
