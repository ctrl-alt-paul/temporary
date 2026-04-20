/**
 * Phase E §01 §3.4 + §5 — vetoResolver CEO-choice handling.
 * Covers all three choices (approve_higher_tier, wait_credits, force_run),
 * validation (rationale minimum, status gate), and the override block
 * appended to decision_json.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let vetoResolver: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-resolve-veto-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  vetoResolver = await import('../server/services/dex/vetoResolver.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_run_attempts').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
})

function seedPausedTaskWithAttempt(taskId: string, pauseStatus = 'paused_quality_floor', decision?: any) {
  const db = sqlite.getDb()
  db.prepare("INSERT INTO projects (id, name, stage) VALUES ('proj-v', 'Veto', 'build')").run()
  db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, 'proj-v', 'engineering', ?, 'build', ?, 'medium', 'feature')")
    .run(taskId, `Task ${taskId}`, pauseStatus)
  db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status, decision_json) VALUES (?, ?, 1, 's', 'failed', ?)")
    .run(`att-${taskId}`, taskId, decision ? JSON.stringify(decision) : null)
}

describe('resolveVeto — choice: approve_higher_tier', () => {
  it('transitions paused_quality_floor → queued and writes ceo_upgraded override', () => {
    seedPausedTaskWithAttempt('t-a', 'paused_quality_floor', {
      chosen: { tier: 3, engine: 'openclaw', model: 'main' },
      veto: { triggered_signal: 'pairing_forbidden', proposed_tier: 3, floor: 2 },
    })
    const result = vetoResolver.resolveVeto('t-a', 'approve_higher_tier', { upgraded_tier: 2 })

    expect(result.choice).toBe('approve_higher_tier')
    expect(result.new_status).toBe('queued')
    expect(result.override.type).toBe('ceo_upgraded')
    expect(result.override.upgraded_tier).toBe(2)
    expect(result.override.at).toMatch(/^\d{4}-\d{2}-\d{2}T/)

    const row = sqlite.getDb().prepare("SELECT status FROM tasks WHERE id = 't-a'").get() as any
    expect(row.status).toBe('queued')

    const attempt = sqlite.getDb().prepare("SELECT decision_json FROM task_run_attempts WHERE task_id = 't-a'").get() as any
    const decision = JSON.parse(attempt.decision_json)
    expect(decision.override.type).toBe('ceo_upgraded')
    expect(decision.override.upgraded_tier).toBe(2)
    // original veto/chosen block preserved
    expect(decision.chosen.engine).toBe('openclaw')
    expect(decision.veto.triggered_signal).toBe('pairing_forbidden')
  })
})

describe('resolveVeto — choice: force_run', () => {
  it('requires a rationale of at least 10 chars', () => {
    seedPausedTaskWithAttempt('t-b')
    expect(() => vetoResolver.resolveVeto('t-b', 'force_run', { rationale: 'short' }))
      .toThrow(/Rationale required/)
  })

  it('accepts a long rationale and writes ceo_forced override with quality_risk=true', () => {
    seedPausedTaskWithAttempt('t-c', 'paused_quality_floor', { chosen: { tier: 3 } })
    const result = vetoResolver.resolveVeto('t-c', 'force_run', {
      rationale: 'Prototype, I own the risk',
    })
    expect(result.new_status).toBe('queued')
    expect(result.override.type).toBe('ceo_forced')
    expect(result.override.quality_risk).toBe(true)
    expect(result.override.rationale).toBe('Prototype, I own the risk')
  })
})

describe('resolveVeto — choice: wait_credits', () => {
  it('transitions paused_quality_floor → paused_credits and writes ceo_waited', () => {
    seedPausedTaskWithAttempt('t-d')
    const result = vetoResolver.resolveVeto('t-d', 'wait_credits')
    expect(result.new_status).toBe('paused_credits')
    expect(result.override.type).toBe('ceo_waited')

    const row = sqlite.getDb().prepare("SELECT status FROM tasks WHERE id = 't-d'").get() as any
    expect(row.status).toBe('paused_credits')
  })

  it('is a no-op transition when task already paused_credits', () => {
    seedPausedTaskWithAttempt('t-e', 'paused_credits')
    const result = vetoResolver.resolveVeto('t-e', 'wait_credits')
    expect(result.new_status).toBe('paused_credits')
  })
})

describe('resolveVeto — validation', () => {
  it('throws NotFoundError when task does not exist', () => {
    expect(() => vetoResolver.resolveVeto('nope', 'approve_higher_tier')).toThrow(/Task.+not.+found/i)
  })

  it('throws ValidationError on unknown choice', () => {
    seedPausedTaskWithAttempt('t-f')
    expect(() => vetoResolver.resolveVeto('t-f', 'not_a_choice' as any)).toThrow(/choice must be/)
  })

  it('throws ValidationError when task is not in a paused status', () => {
    const db = sqlite.getDb()
    db.prepare("INSERT OR IGNORE INTO projects (id, name, stage) VALUES ('proj-v', 'Veto', 'build')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES ('t-g', 'proj-v', 'engineering', 'T', 'build', 'in_progress', 'medium', 'feature')").run()
    expect(() => vetoResolver.resolveVeto('t-g', 'wait_credits')).toThrow(/not paused/)
  })
})
