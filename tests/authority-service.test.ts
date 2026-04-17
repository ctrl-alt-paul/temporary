/**
 * Phase E §01 — authorityRulesRepo cascade + authorityService validation tests.
 * Covers the project > role > global specificity ordering, wildcard action
 * handling, and fail-closed default behaviour.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

import * as repo from '../server/repos/authorityRulesRepo.js'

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

describe('authorityRulesRepo.findMostSpecific cascade', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('proj-A', 'Project A', 'build')").run()
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('proj-B', 'Project B', 'build')").run()
  })

  afterAll(() => db.close())

  it('seed rules are loaded from migration 073', () => {
    const all = repo.listAll(db)
    expect(all.length).toBeGreaterThanOrEqual(16) // 13 dex + 2 specialist + 1 ceo
    const ceo = all.find(r => r.role === 'ceo')
    expect(ceo).toBeTruthy()
    expect(ceo?.action).toBe('*')
    expect(ceo?.resolution).toBe('auto')
  })

  it('matches a global dex rule for tier_downgrade', () => {
    const rule = repo.findMostSpecific({ action: 'tier_downgrade', role: 'dex' }, db)
    expect(rule).toBeTruthy()
    expect(rule?.resolution).toBe('auto')
    expect(rule?.role).toBe('dex')
  })

  it('escalates on approve_gate for dex (global seed)', () => {
    const rule = repo.findMostSpecific({ action: 'approve_gate', role: 'dex' }, db)
    expect(rule?.resolution).toBe('escalate')
  })

  it('CEO wildcard matches any action', () => {
    const a = repo.findMostSpecific({ action: 'approve_gate', role: 'ceo' }, db)
    expect(a?.resolution).toBe('auto')
    expect(a?.action).toBe('*')

    const b = repo.findMostSpecific({ action: 'some_novel_action', role: 'ceo' }, db)
    expect(b?.resolution).toBe('auto')
    expect(b?.action).toBe('*')
  })

  it('returns null when no rule matches (resolver treats as escalate)', () => {
    // No role supplied + an action that no global-no-role rule covers
    const rule = repo.findMostSpecific({ action: 'completely_made_up_action' }, db)
    expect(rule).toBeNull()
  })

  it('project+role rule wins over global+role rule', () => {
    // Add a project-specific escalate override for tier_downgrade+dex on proj-A
    repo.insert({
      id: 'test_proj_A_dex_downgrade',
      scope: 'project',
      project_id: 'proj-A',
      role: 'dex',
      action: 'tier_downgrade',
      condition_json: null,
      resolution: 'escalate',
      rationale: 'project A is production-sensitive',
      created_by: 'test',
    }, db)

    // For proj-A + dex: project+role rule wins
    const withProject = repo.findMostSpecific({ action: 'tier_downgrade', projectId: 'proj-A', role: 'dex' }, db)
    expect(withProject?.id).toBe('test_proj_A_dex_downgrade')
    expect(withProject?.resolution).toBe('escalate')

    // For proj-B + dex: falls through to the global seed
    const otherProject = repo.findMostSpecific({ action: 'tier_downgrade', projectId: 'proj-B', role: 'dex' }, db)
    expect(otherProject?.id).toBe('seed_dex_tier_downgrade')
    expect(otherProject?.resolution).toBe('auto')

    // Cleanup
    repo.deleteById('test_proj_A_dex_downgrade', db)
  })

  it('project-wide (no role) wins over global+role when role does not match', () => {
    // Block every tier_downgrade on proj-A regardless of role
    repo.insert({
      id: 'test_proj_A_any_downgrade',
      scope: 'project',
      project_id: 'proj-A',
      role: null,
      action: 'tier_downgrade',
      condition_json: null,
      resolution: 'block',
      rationale: 'freeze tiers on proj-A',
      created_by: 'test',
    }, db)

    // A specialist (role=specialist) asking for tier_downgrade on proj-A:
    // - global seed for 'specialist' + 'tier_downgrade' does NOT exist
    // - global seed for 'dex' + 'tier_downgrade' exists (role mismatch)
    // - project+null_role should win with specificity 2
    const rule = repo.findMostSpecific({ action: 'tier_downgrade', projectId: 'proj-A', role: 'specialist' }, db)
    expect(rule?.id).toBe('test_proj_A_any_downgrade')
    expect(rule?.resolution).toBe('block')

    repo.deleteById('test_proj_A_any_downgrade', db)
  })

  it('exact action beats wildcard at same specificity', () => {
    // CEO has a wildcard (action='*'). Add an explicit CEO+pause_task rule.
    repo.insert({
      id: 'test_ceo_pause_task',
      scope: 'global',
      project_id: null,
      role: 'ceo',
      action: 'pause_task',
      condition_json: null,
      resolution: 'log_only',
      rationale: 'explicit rule should beat wildcard',
      created_by: 'test',
    }, db)

    const rule = repo.findMostSpecific({ action: 'pause_task', role: 'ceo' }, db)
    expect(rule?.id).toBe('test_ceo_pause_task')
    expect(rule?.resolution).toBe('log_only')

    repo.deleteById('test_ceo_pause_task', db)
  })

  it('insert + update + delete lifecycle', () => {
    const created = repo.insert({
      id: 'test_lifecycle',
      scope: 'global',
      project_id: null,
      role: 'dex',
      action: 'fake_action',
      condition_json: JSON.stringify({ max: 5 }),
      resolution: 'log_only',
      rationale: 'lifecycle test',
      created_by: 'test',
    }, db)
    expect(created?.id).toBe('test_lifecycle')

    const updated = repo.updateById('test_lifecycle', { resolution: 'escalate', rationale: 'updated' }, db)
    expect(updated?.resolution).toBe('escalate')
    expect(updated?.rationale).toBe('updated')

    const deleted = repo.deleteById('test_lifecycle', db)
    expect(deleted).toBe(true)
    expect(repo.findById('test_lifecycle', db)).toBeNull()
  })
})

describe('authorityService validation (pure, no DB)', () => {
  // These use dynamic import so we don't force getDb() initialisation.
  // The functions under test throw before touching the repo.

  it('create() throws when scope is invalid', async () => {
    const svc = await import('../server/services/dex/authorityService.js')
    expect(() => svc.create({
      id: 'x', scope: 'nonsense' as any, action: 'foo', resolution: 'auto', created_by: 'ceo',
    })).toThrow(/scope must be one of/)
  })

  it('create() throws when resolution is invalid', async () => {
    const svc = await import('../server/services/dex/authorityService.js')
    expect(() => svc.create({
      id: 'x', scope: 'global', action: 'foo', resolution: 'maybe' as any, created_by: 'ceo',
    })).toThrow(/resolution must be one of/)
  })

  it('create() requires project_id when scope=project', async () => {
    const svc = await import('../server/services/dex/authorityService.js')
    expect(() => svc.create({
      id: 'x', scope: 'project', action: 'foo', resolution: 'auto', created_by: 'ceo',
    })).toThrow(/project_id required/)
  })

  it('resolve() throws when action is missing', async () => {
    const svc = await import('../server/services/dex/authorityService.js')
    expect(() => svc.resolve({ action: '' })).toThrow(/action is required/)
  })
})
