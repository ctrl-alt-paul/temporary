/**
 * Phase E §04 §7 — completion report tests (sub-step F).
 * Covers: content generation, per-task roll-up, engine/tier distribution,
 * veto + override counts, disk write, idempotency, no-project-path
 * degraded path, chat message.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let completionReportService: any
let tmpDir: string
let dbPath: string
let projectDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-completion-'))
  dbPath = join(tmpDir, 'test.db')
  projectDir = mkdtempSync(join(tmpdir(), 'phaseE-project-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  completionReportService = await import('../server/services/dex/completionReportService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
  try { rmSync(projectDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_run_attempts').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
  try { db.prepare('DELETE FROM proposals').run() } catch { /* table optional */ }
}

function insertProject(id: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const base = { id, name: `Project ${id}`, stage: 'maintain', path: projectDir, ...extras }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO projects (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
}

function insertTask(id: string, projectId: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const base = {
    id,
    project_id: projectId,
    department_id: 'engineering',
    title: `Task ${id}`,
    stage: 'build',
    status: 'completed',
    priority: 'medium',
    task_type: 'feature',
    completed_at: new Date().toISOString(),
    ...extras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
}

function insertAttempt(taskId: string, opts: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const base = {
    id: `att-${taskId}`,
    task_id: taskId,
    attempt: 1,
    started_at: '2026-04-17T10:00:00Z',
    completed_at: '2026-04-17T10:05:00Z',
    status: 'succeeded',
    engine_used: opts.engine_used || null,
    cost_usd: opts.cost_usd ?? 0,
    decision_json: opts.decision ? JSON.stringify(opts.decision) : null,
  }
  db.prepare(`
    INSERT INTO task_run_attempts
      (id, task_id, attempt, started_at, completed_at, status, engine_used, cost_usd, decision_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(base.id, base.task_id, base.attempt, base.started_at, base.completed_at, base.status, base.engine_used, base.cost_usd, base.decision_json)
}

beforeEach(() => resetWorld())

// ─── Core shape ───────────────────────────────────────────────────────────

describe('generateCompletionReport — core shape', () => {
  it('posts a chat message and writes the disk artefact', () => {
    insertProject('pC1', { total_cost_usd: 0.85 })
    insertTask('c1', 'pC1', { title: 'Scaffold' })
    insertTask('c2', 'pC1', { title: 'Feature' })
    insertAttempt('c1', {
      engine_used: 'codex',
      cost_usd: 0.10,
      decision: { decided_by: 'dex', chosen: { tier: 2, engine: 'codex', model: null } },
    })
    insertAttempt('c2', {
      engine_used: 'claude-code',
      cost_usd: 0.75,
      decision: { decided_by: 'dex', chosen: { tier: 1, engine: 'claude-code', model: 'sonnet' } },
    })
    const result = completionReportService.generateCompletionReport('pC1')
    expect(result.status).toBe('posted')
    expect(result.report_path).toContain('completion-')
    expect(existsSync(result.report_path)).toBe(true)
    const body = readFileSync(result.report_path, 'utf8')
    expect(body).toContain('# Project pC1 — Completion Report')
    expect(body).toContain('Tasks completed: 2 / 2')
    expect(body).toContain('codex: 1')
    expect(body).toContain('claude-code: 1')
    expect(body).toContain('tier-1 1, tier-2 1, tier-3 0')

    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Completion Report%'",
    ).get()
    expect(msg).toBeDefined()
  })

  it('counts vetoes and CEO overrides', () => {
    insertProject('pC2')
    insertTask('v1', 'pC2')
    insertTask('o1', 'pC2')
    insertAttempt('v1', {
      decision: {
        decided_by: 'dex',
        chosen: { tier: 2 },
        veto: { triggered_signal: 'floor_breach', proposed_tier: 3, floor: 2 },
      },
    })
    insertAttempt('o1', {
      decision: {
        decided_by: 'dex',
        chosen: { tier: 3 },
        override: { type: 'ceo_forced', at: '2026-04-17', rationale: 'test' },
      },
    })
    const result = completionReportService.generateCompletionReport('pC2')
    const body = readFileSync(result.report_path, 'utf8')
    expect(body).toContain('Quality-floor vetoes: 1')
    expect(body).toContain('CEO-pinned overrides: 1')
  })

  it('manual vs orchestrated counts', () => {
    insertProject('pC3')
    insertTask('m1', 'pC3')
    insertTask('o2', 'pC3')
    insertAttempt('m1', { decision: { decided_by: 'ceo_manual', chosen: { tier: 1 } } })
    insertAttempt('o2', { decision: { decided_by: 'dex', chosen: { tier: 1 } } })
    const result = completionReportService.generateCompletionReport('pC3')
    const body = readFileSync(result.report_path, 'utf8')
    expect(body).toContain('manual: 1, orchestrated: 1')
  })
})

// ─── Idempotency ──────────────────────────────────────────────────────────

describe('generateCompletionReport — idempotency', () => {
  it('a second call is skipped', () => {
    insertProject('pI')
    insertTask('i1', 'pI')
    completionReportService.generateCompletionReport('pI')
    const second = completionReportService.generateCompletionReport('pI')
    expect(second.status).toBe('skipped')
    expect(second.reason).toBe('already_posted')
  })
})

// ─── Degraded paths ───────────────────────────────────────────────────────

describe('generateCompletionReport — degraded paths', () => {
  it('skips when project not found', () => {
    const result = completionReportService.generateCompletionReport('ghost')
    expect(result.status).toBe('skipped')
    expect(result.reason).toBe('project_not_found')
  })

  it('still writes chat + audit when project has no path', () => {
    insertProject('pNoPath', { path: null })
    insertTask('np1', 'pNoPath')
    const result = completionReportService.generateCompletionReport('pNoPath')
    expect(result.status).toBe('posted')
    expect(result.report_path).toBeNull()
    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Completion Report%'",
    ).get()
    expect(msg).toBeDefined()
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PROJECT_COMPLETED'",
    ).get()
    expect(audit).toBeDefined()
  })
})

// ─── Audit ────────────────────────────────────────────────────────────────

describe('generateCompletionReport — audit', () => {
  it('writes PROJECT_COMPLETED with template-compatible metadata', () => {
    insertProject('pA')
    insertTask('a1', 'pA')
    insertAttempt('a1', { cost_usd: 0.25, decision: { decided_by: 'dex', chosen: { tier: 1 } } })
    completionReportService.generateCompletionReport('pA')
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PROJECT_COMPLETED' AND project_id = 'pA'",
    ).get()
    expect(audit).toBeDefined()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.tasks).toBe(1)
    expect(meta.report_path).toContain('completion-')
    // Keys required by notifications/templates.js project.completed
    expect(meta.project_name).toBe('Project pA')
    expect(typeof meta.total_cost_usd).toBe('number')
    expect(meta.report_url).toBeTruthy()
  })
})
