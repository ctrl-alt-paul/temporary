/**
 * Phase 3b — chainFailureService unit tests.
 *
 * Covers buildAlternatives ranking, resumeDownstream, emitChainPaused
 * end-to-end (audit + chat message), and composeChainPausedMessage shape.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let chainFailureService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phase3b-chain-failure-svc-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  const agentConfig = await import('../server/services/agentConfigService.js')
  agentConfig.loadAll()
  chainFailureService = await import('../server/services/dex/chainFailureService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(async () => {
  await new Promise(r => setTimeout(r, 60))
  const db = sqlite.getDb()
  try { db.prepare('DELETE FROM notifications').run() } catch { /* optional */ }
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
})

function seedProject(id: string) {
  sqlite.getDb().prepare("INSERT INTO projects (id, name, stage) VALUES (?, ?, 'build')").run(id, `Project ${id}`)
}

function seedTask(id: string, projectId: string, departmentId: string = 'engineering') {
  sqlite.getDb().prepare(
    "INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, ?, ?, ?, 'build', 'in_progress', 'medium', 'feature')",
  ).run(id, projectId, departmentId, `Task ${id}`)
}

function seedRow(id: string, projectId: string, taskId: string | null, planId: string | null, planSeq: number | null, status: string) {
  const now = new Date().toISOString()
  sqlite.getDb().prepare(`
    INSERT INTO work_queue (
      id, type, project_id, task_id, title,
      priority, status, schedule_type, timezone,
      estimated_duration_min, plan_id, plan_sequence, depends_on_job_id,
      created_at, updated_at, created_by
    ) VALUES (
      ?, 'task', ?, ?, ?,
      'medium', ?, 'once', 'Australia/Brisbane',
      30, ?, ?, NULL,
      ?, ?, 'ceo'
    )
  `).run(id, projectId, taskId, `Row ${id}`, status, planId, planSeq, now, now)
}

describe('buildAlternatives', () => {
  it('filters the current combo out and ranks upgrades above laterals', () => {
    // Pull a real role's tier ladder from agentConfig — 'echo' is Phase E
    // product-spec specialist with a known multi-tier ladder.
    const ladder = chainFailureService.__test__.buildAlternatives({
      role: 'echo',
      currentEngine: 'openclaw',
      currentModel: 'gpt-5.4',
      currentTier: 2,
    })

    // Current combo excluded
    expect(ladder.find((a: any) => a.engine === 'openclaw' && a.model === 'gpt-5.4')).toBeUndefined()
    // Upgrades (lower tier number = stronger) come first
    if (ladder.length > 1) {
      for (let i = 1; i < ladder.length; i++) {
        expect(ladder[i].tier).toBeGreaterThanOrEqual(ladder[i - 1].tier)
      }
    }
    // Labels present
    for (const alt of ladder) {
      expect(typeof alt.label).toBe('string')
      expect(alt.label.length).toBeGreaterThan(0)
    }
  })

  it('returns empty list when role unknown', () => {
    const ladder = chainFailureService.__test__.buildAlternatives({
      role: 'not-a-real-role',
      currentEngine: 'x',
      currentModel: 'y',
      currentTier: 1,
    })
    expect(ladder).toEqual([])
  })
})

describe('resumeDownstream', () => {
  it('flips all paused_upstream_failed rows in the plan with seq > fromSeq', () => {
    seedProject('pR1')
    seedRow('wq0', 'pR1', null, 'plan-r1', 0, 'failed')
    seedRow('wq1', 'pR1', null, 'plan-r1', 1, 'paused_upstream_failed')
    seedRow('wq2', 'pR1', null, 'plan-r1', 2, 'paused_upstream_failed')
    seedRow('wq3', 'pR1', null, 'plan-r1', 3, 'paused_upstream_failed')

    const count = chainFailureService.__test__.resumeDownstream('plan-r1', 0)
    expect(count).toBe(3)
    const statuses = sqlite.getDb().prepare(
      "SELECT status FROM work_queue WHERE plan_id = 'plan-r1' ORDER BY plan_sequence",
    ).all().map((r: any) => r.status)
    expect(statuses).toEqual(['failed', 'scheduled', 'scheduled', 'scheduled'])
  })

  it('ignores rows in other plans', () => {
    seedProject('pR2')
    seedRow('a', 'pR2', null, 'plan-x', 1, 'paused_upstream_failed')
    seedRow('b', 'pR2', null, 'plan-y', 1, 'paused_upstream_failed')
    chainFailureService.__test__.resumeDownstream('plan-x', 0)
    const yStatus = sqlite.getDb().prepare("SELECT status FROM work_queue WHERE id = 'b'").get().status
    expect(yStatus).toBe('paused_upstream_failed')
  })
})

describe('emitChainPaused — end-to-end', () => {
  it('writes PLAN_CHAIN_PAUSED audit + posts a dex-role chat message', () => {
    seedProject('pE1')
    seedTask('tE1', 'pE1', 'product') // product maps to echo per specialistMap
    seedRow('rFailed', 'pE1', 'tE1', 'plan-e1', 0, 'failed')

    chainFailureService.emitChainPaused({
      failedRowId: 'rFailed',
      failedTaskId: 'tE1',
      projectId: 'pE1',
      planId: 'plan-e1',
      lastError: 'LLM gateway unreachable',
      pausedCount: 3,
    })

    // Audit row
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_CHAIN_PAUSED' AND project_id = 'pE1'",
    ).get()
    expect(audit).toBeDefined()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.failed_task_id).toBe('tE1')
    expect(meta.failed_task_title).toBe('Task tE1')
    expect(meta.last_error).toBe('LLM gateway unreachable')
    expect(meta.paused_count).toBe(3)
    expect(meta.plan_id).toBeUndefined() // plan_id is entity_id, not metadata
    expect(audit.entity_id).toBe('plan-e1')

    // Chat message — role='dex', kind='chain_paused'
    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Chain paused%'",
    ).get()
    expect(msg).toBeDefined()
    expect(msg.role).toBe('dex')
    const chatMeta = JSON.parse(msg.meta_json)
    expect(chatMeta.kind).toBe('chain_paused')
    expect(chatMeta.failed_task_id).toBe('tE1')
    expect(chatMeta.paused_count).toBe(3)
    expect(msg.body).toContain('LLM gateway unreachable')
  })

  it('skips gracefully when task not found', () => {
    seedProject('pE2')
    const result = chainFailureService.emitChainPaused({
      failedRowId: 'any',
      failedTaskId: 'ghost-task',
      projectId: 'pE2',
      planId: 'plan-e2',
      lastError: 'x',
      pausedCount: 0,
    })
    expect(result.status).toBe('skipped')
    expect(result.reason).toBe('task_not_found')
  })
})

describe('composeChainPausedMessage', () => {
  it('includes all required fields + alternatives table + action list', () => {
    const body = chainFailureService.__test__.composeChainPausedMessage({
      failedTask: { id: 't1', title: 'Write product spec' },
      projectName: 'Weather Widget',
      projectStage: 'spec',
      lastError: 'Context window exceeded',
      currentDecision: { engine: 'openclaw', model: 'gpt-5.4', tier: 2 },
      alternatives: [
        { tier: 1, engine: 'claude-code', model: 'sonnet', label: 'Higher capability (stronger tier)' },
        { tier: 2, engine: 'codex', model: 'gpt-5.4', label: 'Same tier, different provider' },
      ],
      pausedCount: 2,
      planId: 'plan-xyz',
    })

    expect(body).toContain('Chain paused — Write product spec failed')
    expect(body).toContain('Project: Weather Widget')
    expect(body).toContain('Stage: spec')
    expect(body).toContain('Context window exceeded')
    expect(body).toContain('openclaw / gpt-5.4 (tier 2)')
    expect(body).toContain('**Alternatives:**')
    expect(body).toContain('| 1 | claude-code | sonnet | Higher capability')
    expect(body).toContain('| 2 | codex | gpt-5.4 | Same tier')
    expect(body).toContain('2 downstream task(s) are paused')
    expect(body).toContain('retry_failed_task(task_id="t1")')
    expect(body).toContain('skip_failed_task(task_id="t1")')
    expect(body).toContain('cancel_plan(plan_id="plan-xyz")')
  })

  it('handles no-alternatives + zero-downstream case', () => {
    const body = chainFailureService.__test__.composeChainPausedMessage({
      failedTask: { id: 't2', title: 'Solo task' },
      projectName: 'P',
      projectStage: 'launch',
      lastError: 'died',
      currentDecision: { engine: null, model: null, tier: null },
      alternatives: [],
      pausedCount: 0,
      planId: 'plan-z',
    })
    expect(body).toContain('No downstream tasks')
    expect(body).not.toContain('**Alternatives:**')
    expect(body).toContain('retry_failed_task(task_id="t2")')
  })
})
