/**
 * P2a commit 1 — DB migration 094 + projectService.updateProject allowlist.
 *
 * Verifies:
 *   - Columns `reports_mode` + `qa_block_mode` exist on `projects` after migration.
 *   - Both are nullable (NULL preserves current behaviour; Phase 3 wires resolvers).
 *   - PATCH allowlist accepts the two new mode columns.
 *   - Allowlist still filters unrecognised fields (defence-in-depth regression).
 *   - Enum values are NOT validated server-side in Phase 2 (Phase 3 resolvers will).
 *
 * Spec: docs/dex/phase-2-projects-settings/06-backend-contract.md.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let projectService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'p2a-migration-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  projectService = await import('../server/services/projectService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM projects').run()
})

function seed(id: string) {
  sqlite.getDb().prepare(
    "INSERT INTO projects (id, name, stage, status) VALUES (?, ?, 'spec', 'active')",
  ).run(id, `Project ${id}`)
}

describe('migration 094 — reports_mode + qa_block_mode columns', () => {
  it('adds both columns as nullable', () => {
    const cols = sqlite.getDb().prepare('PRAGMA table_info(projects)').all() as Array<{ name: string; notnull: number }>
    const names = cols.map(c => c.name)
    expect(names).toContain('reports_mode')
    expect(names).toContain('qa_block_mode')
    expect(cols.find(c => c.name === 'reports_mode')?.notnull).toBe(0)
    expect(cols.find(c => c.name === 'qa_block_mode')?.notnull).toBe(0)
  })

  it('new rows default to NULL', () => {
    seed('pNull')
    const row = sqlite.getDb().prepare('SELECT reports_mode, qa_block_mode FROM projects WHERE id = ?').get('pNull')
    expect(row.reports_mode).toBeNull()
    expect(row.qa_block_mode).toBeNull()
  })
})

describe('updateProject allowlist — Phase 2 fields', () => {
  it('accepts reports_mode + qa_block_mode via PATCH', () => {
    seed('pPatch')
    projectService.updateProject('pPatch', { reports_mode: 'every_stage', qa_block_mode: 'auto_fix' })
    const row = sqlite.getDb().prepare('SELECT reports_mode, qa_block_mode FROM projects WHERE id = ?').get('pPatch')
    expect(row.reports_mode).toBe('every_stage')
    expect(row.qa_block_mode).toBe('auto_fix')
  })

  it('allows clearing back to NULL via explicit null', () => {
    seed('pClear')
    projectService.updateProject('pClear', { reports_mode: 'final_only' })
    projectService.updateProject('pClear', { reports_mode: null })
    const row = sqlite.getDb().prepare('SELECT reports_mode FROM projects WHERE id = ?').get('pClear')
    expect(row.reports_mode).toBeNull()
  })

  it('filters unrecognised fields (defence-in-depth)', () => {
    seed('pFilter')
    // Pretend caller tries to smuggle an arbitrary column.
    projectService.updateProject('pFilter', {
      reports_mode: 'off',
      arbitrary_injected_column: 'pwned', // not in allowlist
    })
    const row = sqlite.getDb().prepare('SELECT reports_mode FROM projects WHERE id = ?').get('pFilter')
    expect(row.reports_mode).toBe('off')
    // Sanity: the PRAGMA shouldn't now contain the injected column.
    const cols = (sqlite.getDb().prepare('PRAGMA table_info(projects)').all() as Array<{ name: string }>).map(c => c.name)
    expect(cols).not.toContain('arbitrary_injected_column')
  })

  it('accepts any string value (no server-side enum check — Phase 3 resolvers validate)', () => {
    seed('pLoose')
    projectService.updateProject('pLoose', { reports_mode: 'garbage_value', qa_block_mode: 'not_a_real_mode' })
    const row = sqlite.getDb().prepare('SELECT reports_mode, qa_block_mode FROM projects WHERE id = ?').get('pLoose')
    // Documented non-goal for P2a: the resolver catches invalid values at read time.
    expect(row.reports_mode).toBe('garbage_value')
    expect(row.qa_block_mode).toBe('not_a_real_mode')
  })
})
