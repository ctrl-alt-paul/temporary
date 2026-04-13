// Tests for R19: Backend canvas CRUD unification
import { describe, it, expect, vi } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import Database from 'better-sqlite3'

const ROOT = join(__dirname, '..')

function readSrc(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
}

// ── In-memory DB setup ──────────────────────────────────────────────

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

// ── Mock getDb to return test DB ────────────────────────────────────

let testDb: Database.Database

vi.mock('../server/db/sqlite.js', () => ({
  getDb: () => testDb,
}))

// ── Unit tests for createCanvasCrud ─────────────────────────────────

describe('R19: createCanvasCrud factory', () => {
  let createCanvasCrud: any

  beforeAll(async () => {
    testDb = setupTestDb()
    // Seed an idea for FK constraints
    testDb.prepare(`INSERT INTO ideas (id, name, status, created_at, updated_at) VALUES ('idea-1', 'Test Idea', 'exploring', datetime('now'), datetime('now'))`).run()
    // Seed a project for FK constraints
    testDb.prepare(`INSERT INTO projects (id, name, slug, stage, created_at, updated_at) VALUES ('proj-1', 'Test Project', 'test-project', 'spec', datetime('now'), datetime('now'))`).run()
    const mod = await import('../server/services/canvasService.js')
    createCanvasCrud = mod.createCanvasCrud
  })

  afterAll(() => {
    testDb.close()
  })

  describe('Ideas Lab canvas (canvas_items table)', () => {
    const VALID_SECTIONS = ['name', 'description', 'problem', 'users', 'features', 'design', 'tech', 'scale', 'monetisation', 'competitive', 'constraints', 'risks', 'metrics', 'decisions', 'questions']
    let canvas: any

    beforeAll(() => {
      canvas = createCanvasCrud({
        table: 'canvas_items',
        foreignKey: 'idea_id',
        validSections: VALID_SECTIONS,
        extraInsertCols: ['priority', 'severity', 'blocking', 'rationale'],
        extraUpdateCols: ['priority', 'severity', 'blocking', 'rationale'],
        booleanCols: ['blocking'],
      })
    })

    it('addItem creates a canvas item with correct section', () => {
      const item = canvas.addItem('idea-1', { section: 'name', content: 'My App' })
      expect(item).toBeTruthy()
      expect(item.section).toBe('name')
      expect(item.content).toBe('My App')
      expect(item.idea_id).toBe('idea-1')
      expect(item.sort_order).toBe(0)
    })

    it('addItem rejects invalid section', () => {
      expect(() => canvas.addItem('idea-1', { section: 'bogus', content: 'x' })).toThrow('Invalid section')
    })

    it('addItem auto-increments sort_order within same section', () => {
      const item1 = canvas.addItem('idea-1', { section: 'features', content: 'Feature A', priority: 'must' })
      const item2 = canvas.addItem('idea-1', { section: 'features', content: 'Feature B', priority: 'should' })
      expect(item2.sort_order).toBe(item1.sort_order + 1)
    })

    it('addItem stores extra columns (priority, severity, blocking)', () => {
      const item = canvas.addItem('idea-1', { section: 'risks', content: 'Risk 1', severity: 'high', blocking: true, rationale: 'important' })
      expect(item.severity).toBe('high')
      expect(item.blocking).toBe(1) // boolean → integer
      expect(item.rationale).toBe('important')
    })

    it('getItems returns all items for a parent', () => {
      const items = canvas.getItems('idea-1')
      expect(items.length).toBeGreaterThanOrEqual(3)
    })

    it('getItem returns a single item by ID', () => {
      const items = canvas.getItems('idea-1')
      const found = canvas.getItem(items[0].id)
      expect(found.id).toBe(items[0].id)
    })

    it('updateItem modifies content and extra columns', () => {
      const items = canvas.getItems('idea-1')
      const first = items[0]
      const updated = canvas.updateItem(first.id, { content: 'Updated App Name', blocking: false })
      expect(updated.content).toBe('Updated App Name')
      expect(updated.blocking).toBe(0)
    })

    it('updateItem with no valid keys returns existing item', () => {
      const items = canvas.getItems('idea-1')
      const existing = canvas.updateItem(items[0].id, { bogus: 'nope' })
      expect(existing).toBeTruthy()
    })

    it('deleteItem removes the item', () => {
      const item = canvas.addItem('idea-1', { section: 'decisions', content: 'To delete' })
      canvas.deleteItem(item.id)
      const found = canvas.getItem(item.id)
      expect(found).toBeUndefined()
    })

    it('hooks are called on add/update/delete', () => {
      const afterAdd = vi.fn()
      const afterUpdate = vi.fn()
      const afterDelete = vi.fn()
      const hookedCanvas = createCanvasCrud({
        table: 'canvas_items',
        foreignKey: 'idea_id',
        validSections: VALID_SECTIONS,
        extraInsertCols: ['priority', 'severity', 'blocking', 'rationale'],
        extraUpdateCols: ['priority', 'severity', 'blocking', 'rationale'],
        booleanCols: ['blocking'],
        hooks: { afterAdd, afterUpdate, afterDelete },
      })
      const item = hookedCanvas.addItem('idea-1', { section: 'problem', content: 'Hook test' })
      expect(afterAdd).toHaveBeenCalledWith('idea-1', expect.objectContaining({ content: 'Hook test' }))

      hookedCanvas.updateItem(item.id, { content: 'Hook test updated' })
      expect(afterUpdate).toHaveBeenCalledWith(item.id, { content: 'Hook test updated' })

      hookedCanvas.deleteItem(item.id)
      expect(afterDelete).toHaveBeenCalledWith('idea-1')
    })
  })

  describe('Project Chat canvas (project_chat_canvas table)', () => {
    const VALID_SECTIONS = ['proposed_tasks', 'task_changes', 'removals', 'brief_changes', 'decisions', 'questions']
    let canvas: any

    beforeAll(() => {
      canvas = createCanvasCrud({
        table: 'project_chat_canvas',
        foreignKey: 'project_id',
        validSections: VALID_SECTIONS,
        activeFilter: 'applied_at IS NULL',
      })
    })

    it('addItem creates an item in project_chat_canvas', () => {
      const item = canvas.addItem('proj-1', { section: 'proposed_tasks', content: 'Build login page' })
      expect(item.project_id).toBe('proj-1')
      expect(item.section).toBe('proposed_tasks')
    })

    it('addItem rejects invalid section', () => {
      expect(() => canvas.addItem('proj-1', { section: 'features', content: 'x' })).toThrow('Invalid section')
    })

    it('getItems filters out applied items', () => {
      // Add and then "apply" an item
      const item = canvas.addItem('proj-1', { section: 'decisions', content: 'Applied decision' })
      testDb.prepare(`UPDATE project_chat_canvas SET applied_at = datetime('now') WHERE id = ?`).run(item.id)

      const items = canvas.getItems('proj-1')
      const appliedIds = items.map((i: any) => i.id)
      expect(appliedIds).not.toContain(item.id)
    })

    it('updateItem modifies content', () => {
      const item = canvas.addItem('proj-1', { section: 'questions', content: 'Original Q' })
      const updated = canvas.updateItem(item.id, { content: 'Updated Q' })
      expect(updated.content).toBe('Updated Q')
    })

    it('deleteItem removes the item', () => {
      const item = canvas.addItem('proj-1', { section: 'removals', content: 'To remove' })
      canvas.deleteItem(item.id)
      expect(canvas.getItem(item.id)).toBeUndefined()
    })
  })
})

// ── Codebase integration checks ─────────────────────────────────────

describe('R19: canvas service codebase structure', () => {
  it('canvasService.js exports createCanvasCrud', () => {
    const src = readSrc('server/services/canvasService.js')
    expect(src).toContain('export function createCanvasCrud')
  })

  it('ideasService.js imports from canvasService', () => {
    const src = readSrc('server/services/ideasService.js')
    expect(src).toContain("from './canvasService.js'")
    expect(src).toContain('createCanvasCrud')
  })

  it('projectChatService.js imports from canvasService', () => {
    const src = readSrc('server/services/projectChatService.js')
    expect(src).toContain("from './canvasService.js'")
    expect(src).toContain('createCanvasCrud')
  })

  it('ideasService still exports getCanvasItems, addCanvasItem, etc.', () => {
    const src = readSrc('server/services/ideasService.js')
    expect(src).toContain('export function getCanvasItems')
    expect(src).toContain('export function addCanvasItem')
    expect(src).toContain('export function updateCanvasItem')
    expect(src).toContain('export function deleteCanvasItem')
    expect(src).toContain('export function getCanvasState')
  })

  it('projectChatService still exports getCanvasItems, addCanvasItem, etc.', () => {
    const src = readSrc('server/services/projectChatService.js')
    expect(src).toContain('export function getCanvasItems')
    expect(src).toContain('export function addCanvasItem')
    expect(src).toContain('export function updateCanvasItem')
    expect(src).toContain('export function deleteCanvasItem')
    expect(src).toContain('export function getCanvasState')
  })

  it('ideasService preserves name sync hooks', () => {
    const src = readSrc('server/services/ideasService.js')
    expect(src).toContain('syncIdeaNameAfterAdd')
    expect(src).toContain('syncIdeaNameAfterUpdate')
    expect(src).toContain('touchIdeaUpdatedAt')
  })

  it('ideasService preserves buildCanvasStateForPrompt', () => {
    const src = readSrc('server/services/ideasService.js')
    expect(src).toContain('export function buildCanvasStateForPrompt')
  })

  it('projectChatService preserves clearCanvasItems (via re-export from canvasApplyService)', () => {
    const svc = readSrc('server/services/projectChatService.js')
    expect(svc).toContain('clearCanvasItems')
    const applySvc = readSrc('server/services/canvasApplyService.js')
    expect(applySvc).toContain('export function clearCanvasItems')
  })

  it('projectChatService preserves getAppliedCanvasItems', () => {
    const src = readSrc('server/services/projectChatService.js')
    expect(src).toContain('export function getAppliedCanvasItems')
  })

  it('VALID_SECTIONS are NOT merged — kept separate', () => {
    const ideas = readSrc('server/constants/sections.js')
    expect(ideas).toContain('VALID_CANVAS_SECTIONS')
    expect(ideas).toContain('VALID_PROJECT_CHAT_SECTIONS')
    // Ideas has 11 sections, Project Chat has 6
    expect(ideas).toContain('name')
    expect(ideas).toContain('proposed_tasks')
  })
})
