/**
 * Phase 3a §012 — stage-path tests for generateCompletionReport.
 *
 * Covers the `ctx = {fromStage, toStage}` branch introduced in commit
 * 8c4ec0b: stage-scoped stats, stage-prefixed artefact, STAGE_REPORT_POSTED
 * audit (not PROJECT_COMPLETED), per-(project, toStage) idempotency, no
 * review-offer block, chat meta_json.kind='stage_report'.
 *
 * Sibling file: tests/dex-completion-report.test.ts covers the default
 * (no-ctx) final-report path.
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
  tmpDir = mkdtempSync(join(tmpdir(), 'phase3a-stage-report-'))
  dbPath = join(tmpDir, 'test.db')
  projectDir = mkdtempSync(join(tmpdir(), 'phase3a-stage-project-'))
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
  const base = { id, name: `Project ${id}`, stage: 'build', path: projectDir, ...extras }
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

// ─── Stage scoping ────────────────────────────────────────────────────────

describe('generateCompletionReport — stage scope', () => {
  it('scopes the per-task table to fromStage only', () => {
    insertProject('pS1')
    insertTask('b1', 'pS1', { title: 'Build one', stage: 'build' })
    insertTask('b2', 'pS1', { title: 'Build two', stage: 'build' })
    insertTask('d1', 'pS1', { title: 'Design one', stage: 'design' })
    insertAttempt('b1', { cost_usd: 0.10, decision: { decided_by: 'dex', chosen: { tier: 2, engine: 'codex' } } })
    insertAttempt('b2', { cost_usd: 0.20, decision: { decided_by: 'dex', chosen: { tier: 2, engine: 'codex' } } })
    insertAttempt('d1', { cost_usd: 9.99, decision: { decided_by: 'dex', chosen: { tier: 1, engine: 'claude-code' } } })

    const result = completionReportService.generateCompletionReport('pS1', { fromStage: 'build', toStage: 'test' })
    expect(result.status).toBe('posted')
    expect(result.kind).toBe('stage')
    expect(result.from_stage).toBe('build')
    expect(result.to_stage).toBe('test')

    const body = readFileSync(result.report_path, 'utf8')
    expect(body).toContain('# Project pS1 — Stage Report (build → test)')
    expect(body).toContain('Build one')
    expect(body).toContain('Build two')
    expect(body).not.toContain('Design one')
  })

  it('uses summed per-task cost — not project.total_cost_usd — when scoped', () => {
    // project.total_cost_usd would over-report a stage slice; commit 077c8f8
    // forces perTask-sum whenever stageFilter is set.
    insertProject('pS2', { total_cost_usd: 99.99 })
    insertTask('c1', 'pS2', { stage: 'build' })
    insertTask('c2', 'pS2', { stage: 'build' })
    insertAttempt('c1', { cost_usd: 0.10, decision: { decided_by: 'dex', chosen: { tier: 2 } } })
    insertAttempt('c2', { cost_usd: 0.20, decision: { decided_by: 'dex', chosen: { tier: 2 } } })

    const result = completionReportService.generateCompletionReport('pS2', { fromStage: 'build', toStage: 'test' })
    const body = readFileSync(result.report_path, 'utf8')
    expect(body).toContain('Total cost: $0.30')
    expect(body).not.toContain('$99.99')
  })
})

// ─── Artefact + chat ──────────────────────────────────────────────────────

describe('generateCompletionReport — stage artefact + chat', () => {
  it('writes docs/reports/stage-<fromStage>-*.md', () => {
    insertProject('pArt')
    insertTask('a1', 'pArt', { stage: 'spec' })
    insertAttempt('a1', { cost_usd: 0.01, decision: { decided_by: 'dex', chosen: { tier: 3 } } })

    const result = completionReportService.generateCompletionReport('pArt', { fromStage: 'spec', toStage: 'design' })
    expect(result.report_path).toContain('/docs/reports/stage-spec-')
    expect(result.report_path).toMatch(/stage-spec-.*\.md$/)
    expect(existsSync(result.report_path)).toBe(true)
  })

  it('omits the "Want me to review" offer block', () => {
    insertProject('pOffer')
    insertTask('o1', 'pOffer', { stage: 'build' })
    insertAttempt('o1', { cost_usd: 0.05, decision: { decided_by: 'dex', chosen: { tier: 2 } } })

    const result = completionReportService.generateCompletionReport('pOffer', { fromStage: 'build', toStage: 'test' })
    const body = readFileSync(result.report_path, 'utf8')
    expect(body).not.toContain('Want me to review')
    expect(body).not.toContain('review_project')
  })

  it('chat message carries meta_json.kind=stage_report with from/to stages', () => {
    insertProject('pMeta')
    insertTask('m1', 'pMeta', { stage: 'build' })
    insertAttempt('m1', { cost_usd: 0.05, decision: { decided_by: 'dex', chosen: { tier: 2 } } })

    completionReportService.generateCompletionReport('pMeta', { fromStage: 'build', toStage: 'test' })
    const msg = sqlite.getDb().prepare(
      "SELECT body, meta_json FROM dex_messages WHERE body LIKE '%Stage Report%'",
    ).get() as { body: string; meta_json: string }
    expect(msg).toBeDefined()
    const meta = JSON.parse(msg.meta_json)
    expect(meta.kind).toBe('stage_report')
    expect(meta.from_stage).toBe('build')
    expect(meta.to_stage).toBe('test')
    expect(meta.report_path).toContain('stage-build-')
  })
})

// ─── Idempotency ──────────────────────────────────────────────────────────

describe('generateCompletionReport — stage idempotency', () => {
  it('second call with same toStage is skipped', () => {
    insertProject('pI1')
    insertTask('i1', 'pI1', { stage: 'build' })
    insertAttempt('i1', { cost_usd: 0.01 })

    const first = completionReportService.generateCompletionReport('pI1', { fromStage: 'build', toStage: 'test' })
    expect(first.status).toBe('posted')
    const second = completionReportService.generateCompletionReport('pI1', { fromStage: 'build', toStage: 'test' })
    expect(second.status).toBe('skipped')
    expect(second.reason).toBe('already_posted')
  })

  it('different toStage still fires on the same project', () => {
    insertProject('pI2')
    insertTask('s1', 'pI2', { stage: 'spec' })
    insertTask('d1', 'pI2', { stage: 'design' })
    insertAttempt('s1', { cost_usd: 0.01 })
    insertAttempt('d1', { cost_usd: 0.02 })

    const first = completionReportService.generateCompletionReport('pI2', { fromStage: 'spec', toStage: 'design' })
    expect(first.status).toBe('posted')
    const second = completionReportService.generateCompletionReport('pI2', { fromStage: 'design', toStage: 'build' })
    expect(second.status).toBe('posted')

    const count = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'STAGE_REPORT_POSTED' AND project_id = 'pI2'",
    ).get() as { n: number }
    expect(count.n).toBe(2)
  })
})

// ─── Audit isolation ──────────────────────────────────────────────────────

describe('generateCompletionReport — stage audit isolation', () => {
  it('emits STAGE_REPORT_POSTED with metadata.to_stage, and NOT PROJECT_COMPLETED / COMPLETION_REVIEW_OFFERED', () => {
    insertProject('pAud')
    insertTask('aud1', 'pAud', { stage: 'build' })
    insertAttempt('aud1', { cost_usd: 0.05, decision: { decided_by: 'dex', chosen: { tier: 2 } } })

    completionReportService.generateCompletionReport('pAud', { fromStage: 'build', toStage: 'test' })

    const stage = sqlite.getDb().prepare(
      "SELECT event_type, metadata_json FROM audit_log WHERE event_type = 'STAGE_REPORT_POSTED' AND project_id = 'pAud'",
    ).get() as { event_type: string; metadata_json: string }
    expect(stage).toBeDefined()
    const meta = JSON.parse(stage.metadata_json)
    expect(meta.to_stage).toBe('test')
    expect(meta.from_stage).toBe('build')
    expect(meta.project_name).toBe('Project pAud')

    const final = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'PROJECT_COMPLETED' AND project_id = 'pAud'",
    ).get() as { n: number }
    expect(final.n).toBe(0)

    const offer = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'COMPLETION_REVIEW_OFFERED' AND project_id = 'pAud'",
    ).get() as { n: number }
    expect(offer.n).toBe(0)
  })

  it('launch→maintain ctx routes to the final path (not the stage path)', () => {
    // Defensive: even if gateService passed ctx for the maintain transition,
    // completionReportService must recognise it as the final path.
    insertProject('pFin')
    insertTask('f1', 'pFin', { stage: 'launch' })
    insertAttempt('f1', { cost_usd: 0.05, decision: { decided_by: 'dex', chosen: { tier: 1 } } })

    completionReportService.generateCompletionReport('pFin', { fromStage: 'launch', toStage: 'maintain' })

    const final = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'PROJECT_COMPLETED' AND project_id = 'pFin'",
    ).get() as { n: number }
    expect(final.n).toBe(1)

    const stage = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'STAGE_REPORT_POSTED' AND project_id = 'pFin'",
    ).get() as { n: number }
    expect(stage.n).toBe(0)
  })
})
