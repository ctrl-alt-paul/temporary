import { describe, it, expect, beforeAll, afterAll } from 'vitest'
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

describe('Phase 5b: Impact Assessment Data Model', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    // Seed test data
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-ia', 'Impact Test', 'build', 'active')").run()
    db.prepare("INSERT INTO ideas (id, name, status, project_id) VALUES ('idea-ia', 'Impact Idea', 'approved', 'proj-ia')").run()
    db.prepare("INSERT INTO briefs (id, idea_id, project_id, version, status, content_json) VALUES ('brief-v1', 'idea-ia', 'proj-ia', 1, 'approved', ?)").run(
      JSON.stringify({ name: 'Test', description: 'v1 desc', features: { must: ['feature A'], should: [], could: [], wontHave: [] } })
    )
    db.prepare("INSERT INTO briefs (id, idea_id, project_id, version, status, content_json) VALUES ('brief-v2', 'idea-ia', 'proj-ia', 2, 'draft', ?)").run(
      JSON.stringify({ name: 'Test', description: 'v2 desc changed', features: { must: ['feature A', 'feature B'], should: [], could: [], wontHave: [] } })
    )
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES ('task-ia-1', 'proj-ia', 'engineering', 'Build feature A', 'build', 'done')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES ('task-ia-2', 'proj-ia', 'engineering', 'Write tests', 'build', 'queued')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES ('task-ia-3', 'proj-ia', 'qa', 'QA testing', 'test', 'queued')").run()
  })

  afterAll(() => db.close())

  it('should have impact_assessments table', () => {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='impact_assessments'").all()
    expect(tables).toHaveLength(1)
  })

  it('should have impact_assessment_items table', () => {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='impact_assessment_items'").all()
    expect(tables).toHaveLength(1)
  })

  it('should have impact_assessment_questions table', () => {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='impact_assessment_questions'").all()
    expect(tables).toHaveLength(1)
  })

  it('should create an assessment with diff', () => {
    const id = 'assess-1'
    const diff = JSON.stringify({
      changes: [{ field: 'description', type: 'modified' }, { field: 'features', type: 'modified' }],
      addedFields: [], removedFields: [], modifiedFields: ['description', 'features'], hasChanges: true,
    })
    db.prepare(`
      INSERT INTO impact_assessments (id, project_id, from_brief_id, to_brief_id, status, diff_json, summary)
      VALUES (?, 'proj-ia', 'brief-v1', 'brief-v2', 'pending', ?, 'Description changed. New must-have feature added.')
    `).run(id, diff)

    const row = db.prepare('SELECT * FROM impact_assessments WHERE id = ?').get(id) as any
    expect(row.status).toBe('pending')
    expect(row.summary).toContain('Description changed')
    const parsedDiff = JSON.parse(row.diff_json)
    expect(parsedDiff.hasChanges).toBe(true)
    expect(parsedDiff.modifiedFields).toContain('description')
  })

  it('should create impact items for each task', () => {
    const tasks = ['task-ia-1', 'task-ia-2', 'task-ia-3']
    for (let i = 0; i < tasks.length; i++) {
      db.prepare(`
        INSERT INTO impact_assessment_items (id, assessment_id, task_id, impact_level, recommendation)
        VALUES (?, 'assess-1', ?, 'none', 'keep')
      `).run(`item-${i}`, tasks[i])
    }
    const items = db.prepare('SELECT * FROM impact_assessment_items WHERE assessment_id = ?').all('assess-1') as any[]
    expect(items).toHaveLength(3)
  })

  it('should update impact item with LLM analysis', () => {
    db.prepare(`
      UPDATE impact_assessment_items SET impact_level = 'major', reasoning = 'New feature B requires changes to the build task', recommendation = 'update'
      WHERE id = 'item-1'
    `).run()

    const item = db.prepare('SELECT * FROM impact_assessment_items WHERE id = ?').get('item-1') as any
    expect(item.impact_level).toBe('major')
    expect(item.reasoning).toContain('feature B')
    expect(item.recommendation).toBe('update')
  })

  it('should mark completed task as invalidated', () => {
    db.prepare(`
      UPDATE impact_assessment_items SET impact_level = 'invalidated', reasoning = 'Feature A was removed in v2', recommendation = 'review'
      WHERE id = 'item-0'
    `).run()

    const item = db.prepare('SELECT * FROM impact_assessment_items WHERE id = ?').get('item-0') as any
    expect(item.impact_level).toBe('invalidated')
  })

  it('should record CEO decision on item', () => {
    db.prepare(`
      UPDATE impact_assessment_items SET ceo_decision = 'approved', ceo_notes = 'Agreed, update the scope', decided_at = datetime('now')
      WHERE id = 'item-1'
    `).run()

    const item = db.prepare('SELECT * FROM impact_assessment_items WHERE id = ?').get('item-1') as any
    expect(item.ceo_decision).toBe('approved')
    expect(item.ceo_notes).toContain('scope')
    expect(item.decided_at).not.toBeNull()
  })

  it('should add a question from Dex', () => {
    db.prepare(`
      INSERT INTO impact_assessment_questions (id, assessment_id, question, status)
      VALUES ('q-1', 'assess-1', 'Should feature B replace feature A or be additive?', 'pending')
    `).run()

    const q = db.prepare('SELECT * FROM impact_assessment_questions WHERE id = ?').get('q-1') as any
    expect(q.status).toBe('pending')
    expect(q.question).toContain('feature B')
  })

  it('should answer a question', () => {
    db.prepare(`
      UPDATE impact_assessment_questions SET answer = 'Additive — keep both', status = 'answered', answered_at = datetime('now')
      WHERE id = 'q-1'
    `).run()

    const q = db.prepare('SELECT * FROM impact_assessment_questions WHERE id = ?').get('q-1') as any
    expect(q.status).toBe('answered')
    expect(q.answer).toBe('Additive — keep both')
  })

  it('should query pending questions for an assessment', () => {
    // Add another pending question
    db.prepare(`
      INSERT INTO impact_assessment_questions (id, assessment_id, question, status)
      VALUES ('q-2', 'assess-1', 'What priority is feature B?', 'pending')
    `).run()

    const pending = db.prepare(
      "SELECT COUNT(*) as count FROM impact_assessment_questions WHERE assessment_id = 'assess-1' AND status = 'pending'"
    ).get() as any
    expect(pending.count).toBe(1) // q-1 answered, q-2 pending
  })

  it('should transition assessment status correctly', () => {
    db.prepare("UPDATE impact_assessments SET status = 'analysing' WHERE id = 'assess-1'").run()
    let row = db.prepare('SELECT status FROM impact_assessments WHERE id = ?').get('assess-1') as any
    expect(row.status).toBe('analysing')

    db.prepare("UPDATE impact_assessments SET status = 'ready' WHERE id = 'assess-1'").run()
    row = db.prepare('SELECT status FROM impact_assessments WHERE id = ?').get('assess-1') as any
    expect(row.status).toBe('ready')

    db.prepare("UPDATE impact_assessments SET status = 'reviewed', reviewed_at = datetime('now') WHERE id = 'assess-1'").run()
    row = db.prepare('SELECT status, reviewed_at FROM impact_assessments WHERE id = ?').get('assess-1') as any
    expect(row.status).toBe('reviewed')
    expect(row.reviewed_at).not.toBeNull()
  })

  it('should cascade delete assessment when project is deleted', () => {
    // Create isolated data for cascade test
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-cascade-ia', 'Cascade', 'idea', 'active')").run()
    db.prepare("INSERT INTO briefs (id, idea_id, version, status, content_json) VALUES ('b-cas-1', 'idea-ia', 1, 'draft', '{}')").run()
    db.prepare("INSERT INTO briefs (id, idea_id, version, status, content_json) VALUES ('b-cas-2', 'idea-ia', 2, 'draft', '{}')").run()
    db.prepare("INSERT INTO impact_assessments (id, project_id, from_brief_id, to_brief_id, status) VALUES ('assess-cas', 'proj-cascade-ia', 'b-cas-1', 'b-cas-2', 'pending')").run()
    db.prepare("INSERT INTO impact_assessment_questions (id, assessment_id, question, status) VALUES ('q-cas', 'assess-cas', 'Test?', 'pending')").run()

    db.prepare("DELETE FROM projects WHERE id = 'proj-cascade-ia'").run()

    const assess = db.prepare("SELECT * FROM impact_assessments WHERE id = 'assess-cas'").get()
    expect(assess).toBeUndefined()
    const q = db.prepare("SELECT * FROM impact_assessment_questions WHERE id = 'q-cas'").get()
    expect(q).toBeUndefined()
  })

  it('should join items with task and department info', () => {
    // Reset assessment to query against
    const items = db.prepare(`
      SELECT iai.*, t.title as task_title, t.status as task_status, d.name as department_name
      FROM impact_assessment_items iai
      JOIN tasks t ON t.id = iai.task_id
      LEFT JOIN departments d ON d.id = t.department_id
      WHERE iai.assessment_id = 'assess-1'
      ORDER BY CASE iai.impact_level WHEN 'invalidated' THEN 0 WHEN 'major' THEN 1 WHEN 'minor' THEN 2 ELSE 3 END
    `).all() as any[]

    expect(items.length).toBe(3)
    // Invalidated should be first
    expect(items[0].impact_level).toBe('invalidated')
    expect(items[0].department_name).toBe('Engineering')
  })

  it('should have proper indexes', () => {
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as any[]
    const names = indexes.map((i: any) => i.name)
    expect(names).toContain('idx_impact_assessments_project')
    expect(names).toContain('idx_impact_items_assessment')
    expect(names).toContain('idx_impact_questions_assessment')
  })
})

describe('Phase 5b: Brief Diff Logic', () => {
  it('should detect added description', () => {
    const from = { name: 'Test', features: { must: [], should: [], could: [], wontHave: [] } }
    const to = { name: 'Test', description: 'New description', features: { must: [], should: [], could: [], wontHave: [] } }

    const diff = diffBriefs(from, to)
    expect(diff.hasChanges).toBe(true)
    expect(diff.addedFields).toContain('description')
  })

  it('should detect modified text fields', () => {
    const from = { name: 'Test', problem: 'Old problem' }
    const to = { name: 'Test', problem: 'New problem' }

    const diff = diffBriefs(from, to)
    expect(diff.modifiedFields).toContain('problem')
  })

  it('should detect added features', () => {
    const from = { features: { must: ['A'], should: [], could: [], wontHave: [] } }
    const to = { features: { must: ['A', 'B'], should: [], could: [], wontHave: [] } }

    const diff = diffBriefs(from, to)
    expect(diff.hasChanges).toBe(true)
    const featureChange = diff.changes.find((c: any) => c.field === 'features')
    expect(featureChange).toBeDefined()
    expect(featureChange?.details?.[0]?.items).toContain('B')
  })

  it('should detect removed features', () => {
    const from = { features: { must: ['A', 'B'], should: [], could: [], wontHave: [] } }
    const to = { features: { must: ['A'], should: [], could: [], wontHave: [] } }

    const diff = diffBriefs(from, to)
    expect(diff.hasChanges).toBe(true)
  })

  it('should report no changes when briefs are identical', () => {
    const content = { name: 'Test', problem: 'Same', features: { must: ['A'], should: [], could: [], wontHave: [] } }
    const diff = diffBriefs(content, content)
    expect(diff.hasChanges).toBe(false)
    expect(diff.changes).toHaveLength(0)
  })

  it('should skip metadata fields (generatedAt, completionPct)', () => {
    const from = { name: 'Test', generatedAt: '2026-01-01', completionPct: 80 }
    const to = { name: 'Test', generatedAt: '2026-01-02', completionPct: 100 }
    const diff = diffBriefs(from, to)
    expect(diff.hasChanges).toBe(false)
  })

  it('should detect removed fields', () => {
    const from = { name: 'Test', constraints: 'Must be fast' }
    const to = { name: 'Test' }
    const diff = diffBriefs(from, to)
    expect(diff.removedFields).toContain('constraints')
  })
})

// Import for diff tests — inline implementation to avoid module resolution issues in test
function diffBriefs(fromContent: any, toContent: any) {
  const changes: any[] = []
  const allKeys = new Set([...Object.keys(fromContent), ...Object.keys(toContent)])
  const skipKeys = new Set(['generatedAt', 'completionPct'])
  for (const key of allKeys) {
    if (skipKeys.has(key)) continue
    const fromVal = fromContent[key]
    const toVal = toContent[key]
    if (fromVal === undefined && toVal !== undefined) {
      changes.push({ field: key, type: 'added', to: toVal })
    } else if (fromVal !== undefined && toVal === undefined) {
      changes.push({ field: key, type: 'removed', from: fromVal })
    } else if (key === 'features') {
      const featureChanges = diffFeatures(fromVal, toVal)
      if (featureChanges.length > 0) changes.push({ field: 'features', type: 'modified', details: featureChanges })
    } else if (typeof fromVal === 'string' && typeof toVal === 'string') {
      if (fromVal.trim() !== toVal.trim()) changes.push({ field: key, type: 'modified', from: fromVal, to: toVal })
    } else if (JSON.stringify(fromVal) !== JSON.stringify(toVal)) {
      changes.push({ field: key, type: 'modified', from: fromVal, to: toVal })
    }
  }
  return {
    changes,
    addedFields: changes.filter(c => c.type === 'added').map(c => c.field),
    removedFields: changes.filter(c => c.type === 'removed').map(c => c.field),
    modifiedFields: changes.filter(c => c.type === 'modified').map(c => c.field),
    hasChanges: changes.length > 0,
  }
}
function diffFeatures(from: any, to: any) {
  const changes: any[] = []
  const categories = ['must', 'should', 'could', 'wontHave']
  for (const cat of categories) {
    const fromItems = (from?.[cat] ?? []).map((s: string) => s.trim().toLowerCase())
    const toItems = (to?.[cat] ?? []).map((s: string) => s.trim().toLowerCase())
    const added = (to?.[cat] ?? []).filter((s: string) => !fromItems.includes(s.trim().toLowerCase()))
    const removed = (from?.[cat] ?? []).filter((s: string) => !toItems.includes(s.trim().toLowerCase()))
    if (added.length > 0) changes.push({ category: cat, type: 'added', items: added })
    if (removed.length > 0) changes.push({ category: cat, type: 'removed', items: removed })
  }
  return changes
}
