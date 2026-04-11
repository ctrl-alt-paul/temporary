/**
 * Phase 5 — safe-writer tests for the evidence normalisation hooks.
 *
 * These tests exercise the osEvidenceWriter surface directly: insert a
 * legacy row (task_run_attempts / scan_runs / job_run_log), invoke the
 * corresponding recordXxxEvidence() helper, and assert that:
 *  - a canonical os_attempts row appears
 *  - at least a cost_record artifact lands in os_artifacts
 *  - a normaliser throw is swallowed (the writer never propagates errors)
 *  - disabling the toggle skips the write entirely
 *
 * The runtime call sites (cliTaskRunner, taskRunnerService, scanExecutionService,
 * jobRunLogService) are not exercised end-to-end — the writer contract is the
 * seam Phase 5 lives behind, and those sites invoke the same helpers.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import fs from 'node:fs'
import os from 'node:os'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let writer: typeof import('../server/services/osEvidenceWriter.js')
let evidence: typeof import('../server/services/osEvidenceService.js')
let db: any
let artifactRoot: string

beforeAll(async () => {
  artifactRoot = fs.mkdtempSync(join(os.tmpdir(), 'os-evidence-writer-'))
  process.env.OS_ARTIFACTS_DIR = artifactRoot

  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-evidence-writer-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  writer = await import('../server/services/osEvidenceWriter.js')
  evidence = await import('../server/services/osEvidenceService.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
  fs.rmSync(artifactRoot, { recursive: true, force: true })
  delete process.env.OS_ARTIFACTS_DIR
  delete process.env.OS_EVIDENCE_CLI
  delete process.env.OS_EVIDENCE_OPENCLAW
  delete process.env.OS_EVIDENCE_SCAN
  delete process.env.OS_EVIDENCE_SCHEDULED_JOB
})

beforeEach(() => {
  db.exec('DELETE FROM os_artifacts')
  db.exec('DELETE FROM os_attempts')
  db.exec('DELETE FROM task_run_attempts')
  db.exec('DELETE FROM tasks')
  db.exec('DELETE FROM projects')
  db.exec('DELETE FROM scan_runs')
  db.exec('DELETE FROM job_run_log')
  db.exec('DELETE FROM work_queue')
})

// ─── Fixtures ───────────────────────────────────────────────────────────────

function seedTaskAndAttempt(opts: {
  attemptId: string
  taskId: string
  sessionKey: string
  department?: string
  status?: string
}) {
  db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-w', 'Writer Test', 'build', 'active')").run()
  db.prepare(
    "INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES (?, 'proj-w', ?, 'A task', 'build', 'in_progress')"
  ).run(opts.taskId, opts.department || 'engineering')
  db.prepare(`
    INSERT INTO task_run_attempts
      (id, task_id, attempt, session_key, tokens_input, tokens_output, cost_usd, model_used, status, completed_at)
    VALUES (?, ?, 1, ?, 100, 200, 0.05, 'sonnet-4-5', ?, datetime('now'))
  `).run(opts.attemptId, opts.taskId, opts.sessionKey, opts.status || 'completed')
}

// ─── CLI (Claude Code) ──────────────────────────────────────────────────────

describe('recordCliAttemptEvidence — Claude Code', () => {
  it('writes a canonical attempt + cost_record artifact', () => {
    seedTaskAndAttempt({
      attemptId: 'att-cli-1',
      taskId: 'task-cli-1',
      sessionKey: 'cli:claude-code:task-cli-1:1',
    })

    writer.recordCliAttemptEvidence('att-cli-1', {
      engine: 'claude-code',
      taskId: 'task-cli-1',
      attempt: 1,
    })

    const attempts = evidence.findAttemptsForSource('task', 'att-cli-1')
    expect(attempts.length).toBe(1)
    expect(attempts[0].engine_type).toBe('claude-cli')
    expect(attempts[0].department_id).toBe('engineering')
    expect(attempts[0].project_id).toBe('proj-w')

    const costs = evidence.findArtifactsByType(attempts[0].id, 'cost_record')
    expect(costs.length).toBe(1)
  })

  it('is idempotent on re-invocation', () => {
    seedTaskAndAttempt({
      attemptId: 'att-cli-2',
      taskId: 'task-cli-2',
      sessionKey: 'cli:claude-code:task-cli-2:1',
    })
    writer.recordCliAttemptEvidence('att-cli-2', { engine: 'claude-code', taskId: 'task-cli-2', attempt: 1 })
    writer.recordCliAttemptEvidence('att-cli-2', { engine: 'claude-code', taskId: 'task-cli-2', attempt: 1 })
    const attempts = evidence.findAttemptsForSource('task', 'att-cli-2')
    expect(attempts.length).toBe(1)
  })

  it('returns null for a missing attempt row without throwing', () => {
    expect(() =>
      writer.recordCliAttemptEvidence('does-not-exist', { engine: 'claude-code', taskId: 'nope', attempt: 1 })
    ).not.toThrow()
  })

  it('skips unknown engines (e.g. codex) silently', () => {
    seedTaskAndAttempt({
      attemptId: 'att-cli-3',
      taskId: 'task-cli-3',
      sessionKey: 'cli:codex:task-cli-3:1',
    })
    const result = writer.recordCliAttemptEvidence('att-cli-3', {
      engine: 'codex',
      taskId: 'task-cli-3',
      attempt: 1,
    })
    expect(result).toBeNull()
    expect(evidence.findAttemptsForSource('task', 'att-cli-3').length).toBe(0)
  })
})

// ─── CLI (Cursor) ───────────────────────────────────────────────────────────

describe('recordCliAttemptEvidence — Cursor', () => {
  it('dispatches to the cursor normaliser when engine=cursor', () => {
    seedTaskAndAttempt({
      attemptId: 'att-cur-1',
      taskId: 'task-cur-1',
      sessionKey: 'cli:cursor:task-cur-1:1',
    })

    writer.recordCliAttemptEvidence('att-cur-1', {
      engine: 'cursor',
      taskId: 'task-cur-1',
      attempt: 1,
    })

    const attempts = evidence.findAttemptsForSource('task', 'att-cur-1')
    expect(attempts.length).toBe(1)
    expect(attempts[0].engine_type).toBe('cursor')
  })
})

// ─── OpenClaw ───────────────────────────────────────────────────────────────

describe('recordOpenClawAttemptEvidence', () => {
  it('writes a canonical attempt for oc: sessions', () => {
    seedTaskAndAttempt({
      attemptId: 'att-oc-1',
      taskId: 'task-oc-1',
      sessionKey: 'oc:agent-xyz',
    })

    writer.recordOpenClawAttemptEvidence('att-oc-1')

    const attempts = evidence.findAttemptsForSource('task', 'att-oc-1')
    expect(attempts.length).toBe(1)
    expect(attempts[0].engine_type).toBe('openclaw')
    expect(attempts[0].session_ref).toBe('oc:agent-xyz')
  })

  it('accepts agent:main:dept-… orchestrator session keys', () => {
    seedTaskAndAttempt({
      attemptId: 'att-oc-2',
      taskId: 'task-oc-2',
      sessionKey: 'agent:main:dept-design:proj-proj-w:task-task-oc-2:run-abcd1234',
    })
    writer.recordOpenClawAttemptEvidence('att-oc-2')
    const attempts = evidence.findAttemptsForSource('task', 'att-oc-2')
    expect(attempts.length).toBe(1)
    expect(attempts[0].engine_type).toBe('openclaw')
  })
})

// ─── Scan ───────────────────────────────────────────────────────────────────

describe('recordScanEvidence', () => {
  it('writes a scan source_type attempt', () => {
    db.prepare(`
      INSERT INTO scan_runs (id, mode, depth, config_json, status, completed_at, model_used, result_summary, cost_usd)
      VALUES ('scan-1', 'open', 'quick', '{}', 'completed', datetime('now'), 'sonnet-4-5', 'Found 3 ideas', 0.12)
    `).run()

    writer.recordScanEvidence('scan-1')

    const attempts = evidence.findAttemptsForSource('scan', 'scan-1')
    expect(attempts.length).toBe(1)
    expect(attempts[0].status).toBe('completed')
    expect(attempts[0].cost_usd).toBeCloseTo(0.12)
  })
})

// ─── Scheduled Job ─────────────────────────────────────────────────────────

describe('recordScheduledJobEvidence', () => {
  it('writes a scheduled_job source_type attempt', () => {
    db.prepare(`
      INSERT INTO work_queue (id, type, title, schedule_type)
      VALUES ('job-1', 'general', 'A scheduled job', 'manual')
    `).run()
    db.prepare(`
      INSERT INTO job_run_log (id, job_id, status, started_at, completed_at, duration_sec, actual_cost_usd, result_summary)
      VALUES ('jrl-1', 'job-1', 'completed', datetime('now', '-10 seconds'), datetime('now'), 10, 0.02, 'job done')
    `).run()

    writer.recordScheduledJobEvidence('jrl-1')

    const attempts = evidence.findAttemptsForSource('scheduled_job', 'jrl-1')
    expect(attempts.length).toBe(1)
    expect(attempts[0].status).toBe('completed')
  })
})

// ─── Safety guarantees ─────────────────────────────────────────────────────

describe('writer safety guarantees', () => {
  it('a broken row returns null instead of throwing (CLI path)', () => {
    // Seed a row with a session_key that will make the claude-cli
    // normaliser reject it — writer must swallow the error.
    seedTaskAndAttempt({
      attemptId: 'att-bad-1',
      taskId: 'task-bad-1',
      sessionKey: 'oc:wrong-prefix-for-cli',
    })

    expect(() =>
      writer.recordCliAttemptEvidence('att-bad-1', {
        engine: 'claude-code',
        taskId: 'task-bad-1',
        attempt: 1,
      })
    ).not.toThrow()

    expect(evidence.findAttemptsForSource('task', 'att-bad-1').length).toBe(0)
  })

  it('toggle off → no canonical rows are written', async () => {
    // EVIDENCE_TOGGLES is a plain exported object; the writer reads
    // .cli at each call, so mutating a property is enough to flip the
    // gate at runtime. Restored in the finally block.
    const { EVIDENCE_TOGGLES } = await import('../server/config.js')
    const original = EVIDENCE_TOGGLES.cli
    EVIDENCE_TOGGLES.cli = false

    try {
      seedTaskAndAttempt({
        attemptId: 'att-off-1',
        taskId: 'task-off-1',
        sessionKey: 'cli:claude-code:task-off-1:1',
      })

      const result = writer.recordCliAttemptEvidence('att-off-1', {
        engine: 'claude-code',
        taskId: 'task-off-1',
        attempt: 1,
      })
      expect(result).toBeNull()
      expect(evidence.findAttemptsForSource('task', 'att-off-1').length).toBe(0)
    } finally {
      EVIDENCE_TOGGLES.cli = original
    }
  })
})
